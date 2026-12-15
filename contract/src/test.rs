use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    Address, Bytes, BytesN, Env,
};

fn hash(env: &Env, secret: &BytesN<32>) -> BytesN<32> {
    env.crypto()
        .sha256(&Bytes::from_array(env, &secret.to_array()))
        .to_bytes()
}

fn secret(env: &Env, byte: u8) -> BytesN<32> {
    BytesN::from_array(env, &[byte; 32])
}

fn deploy(env: &Env) -> (TrueRollClient<'_>, Address, Address, Address) {
    env.mock_all_auths();
    let contract_id = env.register(TrueRoll, ());
    let house = Address::generate(env);
    let player = Address::generate(env);
    let admin = Address::generate(env);
    let sac = env.register_stellar_asset_contract_v2(admin);
    let token = sac.address();

    let asset_admin = StellarAssetClient::new(env, &token);
    asset_admin.mint(&player, &100_000_000);
    // Bankroll the contract so winning bets can be paid.
    asset_admin.mint(&contract_id, &1_000_000_000);

    let client = TrueRollClient::new(env, &contract_id);
    client.initialize(&house, &token);
    (client, contract_id, house, player)
}

#[test]
fn initialize_stores_house_and_token() {
    let env = Env::default();
    let (client, _contract, house, _player) = deploy(&env);
    assert_eq!(client.get_house(), house);
    assert_eq!(client.get_game_count(), 0);
    assert_eq!(client.payout_multiplier(), 5);
}

#[test]
#[should_panic]
fn initialize_twice_fails() {
    let env = Env::default();
    let (client, _c, house, _p) = deploy(&env);
    client.initialize(&house, &Address::generate(&env));
}

#[test]
fn place_bet_escrows_the_amount_and_counts_the_game() {
    let env = Env::default();
    let (client, contract_id, _house, player) = deploy(&env);
    let hs = secret(&env, 3u8);
    client.house_commit(&client.get_house(), &hash(&env, &hs));

    let before = TokenClient::new(&env, &client.get_token()).balance(&player);
    let id = client.place_bet(&player, &10_000_000, &3, &hash(&env, &secret(&env, 4u8)));
    let after = TokenClient::new(&env, &client.get_token()).balance(&player);

    assert_eq!(id, 1);
    assert_eq!(client.get_game_count(), 1);
    assert_eq!(before - after, 10_000_000);
    assert_eq!(
        TokenClient::new(&env, &client.get_token()).balance(&contract_id),
        1_000_000_000 + 10_000_000
    );

    let game = client.get_game(&1).unwrap();
    assert_eq!(game.player, player);
    assert_eq!(game.bet_amount, 10_000_000);
    assert_eq!(game.status, GameStatus::WaitingForPlayerReveal);
}

#[test]
#[should_panic]
fn place_bet_without_house_commit_fails() {
    let env = Env::default();
    let (client, _c, _h, player) = deploy(&env);
    client.place_bet(&player, &10_000_000, &3, &hash(&env, &secret(&env, 4u8)));
}

#[test]
#[should_panic]
fn place_bet_rejects_an_out_of_range_guess() {
    let env = Env::default();
    let (client, _c, _h, player) = deploy(&env);
    client.house_commit(&client.get_house(), &hash(&env, &secret(&env, 3u8)));
    client.place_bet(&player, &10_000_000, &7, &hash(&env, &secret(&env, 4u8)));
}

#[test]
#[should_panic]
fn place_bet_rejects_a_bet_below_the_minimum() {
    let env = Env::default();
    let (client, _c, _h, player) = deploy(&env);
    client.house_commit(&client.get_house(), &hash(&env, &secret(&env, 3u8)));
    client.place_bet(&player, &999_999, &3, &hash(&env, &secret(&env, 4u8)));
}

#[test]
fn reveal_flow_settles_and_pays_five_times_on_a_winning_guess() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    let house_secret = secret(&env, 12u8);
    let player_secret = secret(&env, 34u8);
    client.house_commit(&house, &hash(&env, &house_secret));

    // Compute the roll the contract will produce so the guess can win.
    let roll = combine(&player_secret, &house_secret);
    let bet = 10_000_000;
    let id = client.place_bet(&player, &bet, &roll, &hash(&env, &player_secret));

    let before = TokenClient::new(&env, &client.get_token()).balance(&player);
    client.reveal_player(&player, &id, &player_secret);
    assert_eq!(
        client.get_game(&id).unwrap().status,
        GameStatus::WaitingForHouseReveal
    );

    let returned = client.reveal_house(&house, &id, &house_secret);
    let after = TokenClient::new(&env, &client.get_token()).balance(&player);

    assert_eq!(returned, roll);
    assert_eq!(after - before, bet * PAYOUT_MULTIPLIER);
    let game = client.get_game(&id).unwrap();
    assert_eq!(game.status, GameStatus::Settled);
    assert_eq!(game.payout, bet * PAYOUT_MULTIPLIER);
}

#[test]
fn reveal_flow_pays_nothing_on_a_losing_guess() {
    let env = Env::default();
    let (client, contract_id, house, player) = deploy(&env);
    let house_secret = secret(&env, 21u8);
    let player_secret = secret(&env, 22u8);
    client.house_commit(&house, &hash(&env, &house_secret));

    let roll = combine(&player_secret, &house_secret);
    let wrong = if roll == 6 { 1 } else { roll + 1 };
    let bet = 10_000_000;
    let id = client.place_bet(&player, &bet, &wrong, &hash(&env, &player_secret));

    let contract_before = TokenClient::new(&env, &client.get_token()).balance(&contract_id);
    client.reveal_player(&player, &id, &player_secret);
    client.reveal_house(&house, &id, &house_secret);
    let contract_after = TokenClient::new(&env, &client.get_token()).balance(&contract_id);

    // The bet was escrowed by place_bet, so a loss leaves the bankroll untouched.
    assert_eq!(contract_after, contract_before);
    assert_eq!(client.get_game(&id).unwrap().payout, 0);
}

#[test]
#[should_panic]
fn reveal_player_rejects_a_mismatched_secret() {
    let env = Env::default();
    let (client, _c, _h, player) = deploy(&env);
    client.house_commit(&client.get_house(), &hash(&env, &secret(&env, 5u8)));
    let id = client.place_bet(&player, &10_000_000, &3, &hash(&env, &secret(&env, 6u8)));
    client.reveal_player(&player, &id, &secret(&env, 8u8));
}

#[test]
fn house_reveal_before_the_player_does_is_rejected() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    let hs = secret(&env, 5u8);
    client.house_commit(&house, &hash(&env, &hs));
    let id = client.place_bet(&player, &10_000_000, &3, &hash(&env, &secret(&env, 6u8)));
    assert!(client.try_reveal_house(&house, &id, &hs).is_err());
}

#[test]
#[should_panic]
fn a_non_house_address_cannot_reveal_the_house_secret() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    let hs = secret(&env, 5u8);
    client.house_commit(&house, &hash(&env, &hs));
    let id = client.place_bet(&player, &10_000_000, &3, &hash(&env, &secret(&env, 6u8)));
    client.reveal_player(&player, &id, &secret(&env, 6u8));
    client.reveal_house(&Address::generate(&env), &id, &hs);
}

#[test]
fn refund_returns_the_bet_but_only_after_the_delay() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    let hs = secret(&env, 11u8);
    client.house_commit(&house, &hash(&env, &hs));
    env.ledger().set_timestamp(10_000);
    let bet = 10_000_000;
    let id = client.place_bet(&player, &bet, &2, &hash(&env, &secret(&env, 12u8)));

    assert!(client.try_refund(&player, &id).is_err());

    let before = TokenClient::new(&env, &client.get_token()).balance(&player);
    env.ledger().set_timestamp(10_000 + REFUND_DELAY_SECS + 1);
    client.refund(&player, &id);
    let after = TokenClient::new(&env, &client.get_token()).balance(&player);

    assert_eq!(after - before, bet);
    assert_eq!(client.get_game(&id).unwrap().status, GameStatus::Refunded);
}

#[test]
fn a_settled_game_cannot_be_refunded() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    let hs = secret(&env, 31u8);
    let ps = secret(&env, 32u8);
    client.house_commit(&house, &hash(&env, &hs));
    env.ledger().set_timestamp(1_000);
    let id = client.place_bet(&player, &10_000_000, &2, &hash(&env, &ps));
    client.reveal_player(&player, &id, &ps);
    client.reveal_house(&house, &id, &hs);

    env.ledger().set_timestamp(1_000 + REFUND_DELAY_SECS + 1);
    assert!(client.try_refund(&player, &id).is_err());
}
#[test]
#[should_panic]
fn place_bet_rejects_a_bet_above_the_maximum() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    client.house_commit(&house, &hash(&env, &secret(&env, 31u8)));
    client.place_bet(
        &player,
        &(MAX_BET + 1),
        &3,
        &hash(&env, &secret(&env, 32u8)),
    );
}
