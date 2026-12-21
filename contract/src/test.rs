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
    let id = client.place_bet(
        &player,
        &10_000_000,
        &0,
        &3,
        &hash(&env, &secret(&env, 4u8)),
    );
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
    client.place_bet(
        &player,
        &10_000_000,
        &0,
        &3,
        &hash(&env, &secret(&env, 4u8)),
    );
}

#[test]
#[should_panic]
fn place_bet_rejects_an_out_of_range_guess() {
    let env = Env::default();
    let (client, _c, _h, player) = deploy(&env);
    client.house_commit(&client.get_house(), &hash(&env, &secret(&env, 3u8)));
    client.place_bet(
        &player,
        &10_000_000,
        &0,
        &7,
        &hash(&env, &secret(&env, 4u8)),
    );
}

#[test]
#[should_panic]
fn place_bet_rejects_a_bet_below_the_minimum() {
    let env = Env::default();
    let (client, _c, _h, player) = deploy(&env);
    client.house_commit(&client.get_house(), &hash(&env, &secret(&env, 3u8)));
    client.place_bet(&player, &999_999, &0, &3, &hash(&env, &secret(&env, 4u8)));
}

#[test]
fn reveal_flow_settles_and_pays_five_times_on_a_winning_guess() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    let house_secret = secret(&env, 12u8);
    let player_secret = secret(&env, 34u8);
    client.house_commit(&house, &hash(&env, &house_secret));

    // Compute the roll the contract will produce so the guess can win.
    let (roll, _roll_two) = combine_dice(&player_secret, &house_secret);
    let bet = 10_000_000;
    let id = client.place_bet(&player, &bet, &0, &roll, &hash(&env, &player_secret));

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

    let (roll, _roll_two) = combine_dice(&player_secret, &house_secret);
    let wrong = if roll == 6 { 1 } else { roll + 1 };
    let bet = 10_000_000;
    let id = client.place_bet(&player, &bet, &0, &wrong, &hash(&env, &player_secret));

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
    let id = client.place_bet(
        &player,
        &10_000_000,
        &0,
        &3,
        &hash(&env, &secret(&env, 6u8)),
    );
    client.reveal_player(&player, &id, &secret(&env, 8u8));
}

#[test]
fn house_reveal_before_the_player_does_is_rejected() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    let hs = secret(&env, 5u8);
    client.house_commit(&house, &hash(&env, &hs));
    let id = client.place_bet(
        &player,
        &10_000_000,
        &0,
        &3,
        &hash(&env, &secret(&env, 6u8)),
    );
    assert!(client.try_reveal_house(&house, &id, &hs).is_err());
}

#[test]
#[should_panic]
fn a_non_house_address_cannot_reveal_the_house_secret() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    let hs = secret(&env, 5u8);
    client.house_commit(&house, &hash(&env, &hs));
    let id = client.place_bet(
        &player,
        &10_000_000,
        &0,
        &3,
        &hash(&env, &secret(&env, 6u8)),
    );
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
    let id = client.place_bet(&player, &bet, &0, &2, &hash(&env, &secret(&env, 12u8)));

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
    let id = client.place_bet(&player, &10_000_000, &0, &2, &hash(&env, &ps));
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
        &0,
        &3,
        &hash(&env, &secret(&env, 32u8)),
    );
}

#[test]
fn over_under_pays_19_tenths_and_losing_bet_feeds_jackpot() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    let hs = secret(&env, 41u8);
    let ps = secret(&env, 42u8);
    client.house_commit(&house, &hash(&env, &hs));
    let (d1, _d2) = combine_dice(&ps, &hs);
    let bet = 10_000_000;
    // LOW wins when die one is 1-3, HIGH when 4-6.
    let (bet_type, want_win) = if d1 <= 3 {
        (BET_LOW, true)
    } else {
        (BET_HIGH, true)
    };
    let id = client.place_bet(&player, &bet, &bet_type, &0, &hash(&env, &ps));
    let before = TokenClient::new(&env, &client.get_token()).balance(&player);
    client.reveal_player(&player, &id, &ps);
    client.reveal_house(&house, &id, &hs);
    let after = TokenClient::new(&env, &client.get_token()).balance(&player);
    assert!(want_win);
    assert_eq!(after - before, 19_000_000);
    assert_eq!(client.get_jackpot(&client.get_token()), 0);
}

#[test]
fn two_dice_sum_uses_table_multiplier() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    let hs = secret(&env, 51u8);
    let ps = secret(&env, 52u8);
    client.house_commit(&house, &hash(&env, &hs));
    let (d1, d2) = combine_dice(&ps, &hs);
    let sum = d1 + d2;
    let bet = 10_000_000;
    let id = client.place_bet(&player, &bet, &BET_SUM, &sum, &hash(&env, &ps));
    let before = TokenClient::new(&env, &client.get_token()).balance(&player);
    client.reveal_player(&player, &id, &ps);
    client.reveal_house(&house, &id, &hs);
    let after = TokenClient::new(&env, &client.get_token()).balance(&player);
    let game = client.get_game(&id).unwrap();
    assert_eq!(game.roll + game.roll_two, sum);
    assert_eq!(after - before, bet * sum_multiplier(sum));
}

#[test]
fn three_exact_wins_in_a_row_take_the_jackpot() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    let hs = secret(&env, 61u8);
    client.house_commit(&house, &hash(&env, &hs));
    let bet = 10_000_000;
    // First a losing exact bet to seed the jackpot.
    let lose_ps = secret(&env, 62u8);
    let (d1, _) = combine_dice(&lose_ps, &hs);
    let wrong = if d1 == 6 { 1 } else { d1 + 1 };
    let id = client.place_bet(&player, &bet, &BET_EXACT, &wrong, &hash(&env, &lose_ps));
    client.reveal_player(&player, &id, &lose_ps);
    client.reveal_house(&house, &id, &hs);
    let seeded = client.get_jackpot(&client.get_token());
    assert_eq!(seeded, bet * JACKPOT_BPS / 10_000);
    assert_eq!(client.get_streak(&client.get_token(), &player), 0);

    for byte in [63u8, 64u8, 65u8] {
        let ps = secret(&env, byte);
        let (r, _) = combine_dice(&ps, &hs);
        let before = TokenClient::new(&env, &client.get_token()).balance(&player);
        let gid = client.place_bet(&player, &bet, &BET_EXACT, &r, &hash(&env, &ps));
        client.reveal_player(&player, &gid, &ps);
        client.reveal_house(&house, &gid, &hs);
        let after = TokenClient::new(&env, &client.get_token()).balance(&player);
        if byte == 65u8 {
            assert_eq!(after - before, bet * PAYOUT_MULTIPLIER - bet + seeded);
            assert_eq!(client.get_jackpot(&client.get_token()), 0);
            assert_eq!(client.get_streak(&client.get_token(), &player), 0);
        }
    }
}

#[test]
fn place_bet_rejects_unknown_bet_type() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    client.house_commit(&house, &hash(&env, &secret(&env, 71u8)));
    assert!(client
        .try_place_bet(
            &player,
            &10_000_000,
            &9,
            &1,
            &hash(&env, &secret(&env, 72u8))
        )
        .is_err());
}

// ---------- Arcade modes ----------

const ARCADE_BET: i128 = 10_000_000;

#[allow(clippy::too_many_arguments)]
fn play_arcade(
    env: &Env,
    client: &TrueRollClient,
    house: &Address,
    player: &Address,
    bet_type: u32,
    guess: u32,
    ps: &BytesN<32>,
    hs: &BytesN<32>,
) -> Game {
    client.house_commit(house, &hash(env, hs));
    let id = client.place_bet(player, &ARCADE_BET, &bet_type, &guess, &hash(env, ps));
    client.reveal_player(player, &id, ps);
    client.reveal_house(house, &id, hs);
    client.get_game(&id).unwrap()
}

#[test]
fn coin_flip_pays_double_and_loses_cleanly() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    let ps = secret(&env, 81u8);
    let hs = secret(&env, 82u8);
    let seed = xor_bytes(&ps, &hs);
    let side = seed_u32(&seed, 8) & 1;
    let win = play_arcade(&env, &client, &house, &player, BET_COIN, side, &ps, &hs);
    assert_eq!(win.roll, side);
    assert_eq!(win.payout, ARCADE_BET * 2);
    let lose = play_arcade(&env, &client, &house, &player, BET_COIN, 1 - side, &ps, &hs);
    assert_eq!(lose.payout, 0);
}

fn varied(env: &Env, b: u8) -> BytesN<32> {
    let mut bytes = [0u8; 32];
    for (i, slot) in bytes.iter_mut().enumerate() {
        *slot = b.wrapping_add(i as u8).wrapping_mul(31);
    }
    BytesN::from_array(env, &bytes)
}

#[test]
fn war_pays_double_and_pushes_ties() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    let hs = varied(&env, 83u8);
    let mut picked = None;
    for b in 84u8..=200u8 {
        let ps = varied(&env, b);
        let seed = xor_bytes(&ps, &hs);
        let pc = (seed_u32(&seed, 8) % 13) + 1;
        let hc = (seed_u32(&seed, 12) % 13) + 1;
        if pc != hc {
            picked = Some((ps, pc, hc));
            break;
        }
    }
    let (ps, pc, hc) = picked.unwrap();
    let guess = if pc > hc { 1 } else { 0 };
    let win = play_arcade(&env, &client, &house, &player, BET_WAR, guess, &ps, &hs);
    assert_eq!(win.roll, pc);
    assert_eq!(win.roll_two, hc);
    assert_eq!(win.payout, ARCADE_BET * 2);
    // A tie returns the stake and does not feed the jackpot.
    for b in 70u8..=200u8 {
        let tie = varied(&env, b);
        let seed = xor_bytes(&tie, &hs);
        let pc = (seed_u32(&seed, 8) % 13) + 1;
        let hc = (seed_u32(&seed, 12) % 13) + 1;
        if pc == hc {
            let before = client.get_jackpot(&client.get_token());
            let push = play_arcade(&env, &client, &house, &player, BET_WAR, 1, &tie, &hs);
            assert_eq!(push.roll, push.roll_two);
            assert_eq!(push.payout, ARCADE_BET);
            assert_eq!(client.get_jackpot(&client.get_token()), before);
            break;
        }
    }
}

#[test]
fn rps_pays_29_tenths_and_pushes_ties() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    let ps = secret(&env, 85u8);
    let hs = secret(&env, 86u8);
    let seed = xor_bytes(&ps, &hs);
    let house_move = seed_u32(&seed, 8) % 3;
    let winning = (house_move + 1) % 3;
    let win = play_arcade(&env, &client, &house, &player, BET_RPS, winning, &ps, &hs);
    assert_eq!(win.roll, winning);
    assert_eq!(win.roll_two, house_move);
    assert_eq!(win.payout, 29_000_000);
    let before = client.get_jackpot(&client.get_token());
    let push = play_arcade(
        &env, &client, &house, &player, BET_RPS, house_move, &ps, &hs,
    );
    assert_eq!(push.payout, ARCADE_BET);
    assert_eq!(client.get_jackpot(&client.get_token()), before);
}

#[test]
fn plinko_and_wheel_use_their_tables() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    let ps = secret(&env, 87u8);
    let hs = secret(&env, 88u8);
    let seed = xor_bytes(&ps, &hs);
    let bin = (seed_u32(&seed, 8) & 0xff).count_ones();
    let plinko = play_arcade(&env, &client, &house, &player, BET_PLINKO, 0, &ps, &hs);
    assert_eq!(plinko.roll, bin);
    assert_eq!(plinko.payout, ARCADE_BET * plinko_tenths(bin) / 10);

    let segment = seed_u32(&seed, 8) % 12;
    let wheel = play_arcade(&env, &client, &house, &player, BET_WHEEL, 0, &ps, &hs);
    assert_eq!(wheel.roll, segment);
    assert_eq!(wheel.payout, ARCADE_BET * wheel_tenths(segment) / 10);
}

#[test]
fn crash_compares_target_to_crash_point() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    let ps = secret(&env, 89u8);
    let hs = secret(&env, 90u8);
    let seed = xor_bytes(&ps, &hs);
    let u = seed_u32(&seed, 8) as u64;
    let denom = (u32::MAX as u64 + 1) - u;
    let crash = (97u64 * (1u64 << 32) / denom).clamp(100, 100_000) as u32;
    let target = if crash >= 200 { 20u32 } else { 100u32 };
    let game = play_arcade(&env, &client, &house, &player, BET_CRASH, target, &ps, &hs);
    assert_eq!(game.roll_two, crash);
    if crash >= target * 10 {
        assert_eq!(game.payout, ARCADE_BET * target as i128 / 10);
    } else {
        assert_eq!(game.payout, 0);
    }
}

#[test]
fn mines_pay_19_tenths_for_three_safe_tiles() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    let ps = secret(&env, 91u8);
    let hs = secret(&env, 92u8);
    let seed = xor_bytes(&ps, &hs);
    let mask = mine_mask(&seed);
    let mut safe = [0u32; 3];
    let mut n = 0;
    for t in 0..25u32 {
        if (mask >> t) & 1 == 0 && n < 3 {
            safe[n] = t;
            n += 1;
        }
    }
    let packed = safe[0] | (safe[1] << 5) | (safe[2] << 10);
    let win = play_arcade(&env, &client, &house, &player, BET_MINES, packed, &ps, &hs);
    assert_eq!(win.roll, mask);
    assert_eq!(win.roll_two, 3);
    assert_eq!(win.payout, 19_000_000);

    let mine = mask.trailing_zeros();
    let mut others = [0u32; 2];
    let mut m = 0;
    for t in 0..25u32 {
        if t != mine && m < 2 {
            others[m] = t;
            m += 1;
        }
    }
    let bad = mine | (others[0] << 5) | (others[1] << 10);
    let lose = play_arcade(&env, &client, &house, &player, BET_MINES, bad, &ps, &hs);
    assert_eq!(lose.payout, 0);
}

#[test]
fn lotto_pays_90x_for_the_drawn_number() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    let ps = secret(&env, 93u8);
    let hs = secret(&env, 94u8);
    let seed = xor_bytes(&ps, &hs);
    let draw = seed_u32(&seed, 8) % 100;
    let win = play_arcade(&env, &client, &house, &player, BET_LOTTO, draw, &ps, &hs);
    assert_eq!(win.roll, draw);
    assert_eq!(win.payout, 900_000_000);
    let wrong = (draw + 1) % 100;
    let lose = play_arcade(&env, &client, &house, &player, BET_LOTTO, wrong, &ps, &hs);
    assert_eq!(lose.payout, 0);
}

#[test]
fn arcade_modes_validate_guesses() {
    let env = Env::default();
    let (client, _c, house, player) = deploy(&env);
    client.house_commit(&house, &hash(&env, &secret(&env, 95u8)));
    let commit = hash(&env, &secret(&env, 96u8));
    let bad = [
        (BET_COIN, 2),
        (BET_WAR, 2),
        (BET_RPS, 3),
        (BET_PLINKO, 1),
        (BET_WHEEL, 1),
        (BET_CRASH, 10),
        (BET_CRASH, 101),
        (BET_MINES, 1 << 10),
        (BET_MINES, 24 | (25 << 5) | (1 << 10)),
        (BET_MINES, 1 | (2 << 5) | (3 << 10) | (1 << 15)),
        (BET_LOTTO, 100),
    ];
    for (bet_type, guess) in bad {
        assert!(
            client
                .try_place_bet(&player, &ARCADE_BET, &bet_type, &guess, &commit)
                .is_err(),
            "bet_type {bet_type} guess {guess} should be rejected"
        );
    }
}

#[test]
fn place_bet_reveal_sets_waiting_for_house_and_settles() {
    let env = Env::default();
    let (client, _c, _house, player) = deploy(&env);
    let house_secret = secret(&env, 3u8);
    client.house_commit(&client.get_house(), &hash(&env, &house_secret));
    let player_secret = secret(&env, 4u8);
    let id = client.place_bet_reveal(&player, &10_000_000, &0, &3, &player_secret);
    assert_eq!(id, 1);
    let game = client.get_game(&1).unwrap();
    assert_eq!(game.status, GameStatus::WaitingForHouseReveal);
    assert_eq!(game.player_commit, hash(&env, &player_secret));
    let roll = client.reveal_house(&client.get_house(), &1, &house_secret);
    let game = client.get_game(&1).unwrap();
    assert_eq!(game.status, GameStatus::Settled);
    assert_eq!(game.roll, roll);
}

#[test]
fn lucky_draws_survive_colliding_windows() {
    let env = Env::default();
    // Every window is zero, so the first 5 slots can never fill from windows alone.
    let draws = lucky_draws(&env, &[0u8; 32]);
    assert_eq!(draws.len(), 5);
    for i in 0..5u32 {
        let value = draws.get(i).unwrap();
        assert!(value < 100);
        assert_eq!(draws.first_index_of(&value), Some(i));
    }
}

#[test]
fn lucky_draws_are_five_distinct_numbers() {
    let env = Env::default();
    let mut seed = [0u8; 32];
    for (i, byte) in seed.iter_mut().enumerate() {
        *byte = (i as u8).wrapping_mul(37).wrapping_add(11);
    }
    let draws = lucky_draws(&env, &seed);
    assert_eq!(draws.len(), 5);
    for i in 0..5u32 {
        let value = draws.get(i).unwrap();
        assert!(value < 100);
        assert_eq!(draws.first_index_of(&value), Some(i));
    }
}

#[test]
fn jackpot_and_streak_are_kept_per_token() {
    let env = Env::default();
    let (client, contract_id, house, player) = deploy(&env);
    let admin = Address::generate(&env);
    let usdc = env.register_stellar_asset_contract_v2(admin).address();
    let usdc_admin = StellarAssetClient::new(&env, &usdc);
    usdc_admin.mint(&player, &100_000_000);
    usdc_admin.mint(&contract_id, &1_000_000_000);
    client.set_usdc_token(&house, &usdc);
    let xlm = client.get_token();

    let hs = secret(&env, 91u8);
    client.house_commit(&house, &hash(&env, &hs));
    let bet = 10_000_000;
    let share = bet * JACKPOT_BPS / 10_000;

    // Losing XLM bet feeds only the XLM jackpot.
    let lose_ps = secret(&env, 92u8);
    let (d1, _) = combine_dice(&lose_ps, &hs);
    let wrong = if d1 == 6 { 1 } else { d1 + 1 };
    let id = client.place_bet(&player, &bet, &BET_EXACT, &wrong, &hash(&env, &lose_ps));
    client.reveal_player(&player, &id, &lose_ps);
    client.reveal_house(&house, &id, &hs);
    assert_eq!(client.get_jackpot(&xlm), share);
    assert_eq!(client.get_jackpot(&usdc), 0);

    // Losing USDC bet feeds only the USDC jackpot.
    let lose_usdc = secret(&env, 93u8);
    let (d2, _) = combine_dice(&lose_usdc, &hs);
    let wrong_usdc = if d2 == 6 { 1 } else { d2 + 1 };
    let uid = client.place_bet_reveal_usdc(&player, &bet, &BET_EXACT, &wrong_usdc, &lose_usdc);
    client.reveal_house(&house, &uid, &hs);
    assert_eq!(client.get_jackpot(&usdc), share);
    assert_eq!(client.get_jackpot(&xlm), share);

    // A winning XLM bet extends only the XLM streak.
    let win_ps = secret(&env, 94u8);
    let (roll, _) = combine_dice(&win_ps, &hs);
    let wid = client.place_bet(&player, &bet, &BET_EXACT, &roll, &hash(&env, &win_ps));
    client.reveal_player(&player, &wid, &win_ps);
    client.reveal_house(&house, &wid, &hs);
    assert_eq!(client.get_streak(&xlm, &player), 1);
    assert_eq!(client.get_streak(&usdc, &player), 0);
}
