#![no_std]
// The generated token client takes MuxedAddress, so the reference is required.
#![allow(clippy::needless_borrows_for_generic_args)]
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Bytes,
    BytesN, Env, Vec,
};

/// Minimum bet, in stroops. 0.1 XLM.
pub const MIN_BET: i128 = 1_000_000;
/// Maximum bet, in stroops. 1,000 XLM, so one wager cannot drain the bankroll.
pub const MAX_BET: i128 = 10_000_000_000;
/// A correct guess pays this multiple of the bet.
pub const PAYOUT_MULTIPLIER: i128 = 5;
/// Share of every losing bet (in basis points) added to the jackpot.
pub const JACKPOT_BPS: i128 = 200;
/// Exact wins in a row needed to take the jackpot.
pub const STREAK_FOR_JACKPOT: u32 = 3;
/// Bet types. Exact and Sum pay a fixed odds table; Low/High pay 19/10.
pub const BET_EXACT: u32 = 0;
pub const BET_LOW: u32 = 1;
pub const BET_HIGH: u32 = 2;
pub const BET_SUM: u32 = 3;
pub const BET_COIN: u32 = 4;
pub const BET_WAR: u32 = 5;
pub const BET_RPS: u32 = 6;
pub const BET_PLINKO: u32 = 7;
pub const BET_WHEEL: u32 = 8;
pub const BET_CRASH: u32 = 9;
pub const BET_MINES: u32 = 10;
pub const BET_LOTTO: u32 = 11;
pub const BET_ROULETTE: u32 = 12;
pub const BET_LUCKY: u32 = 13;
/// Lucky 100 multi-pick payout multipliers by number of matches (0..=5).
pub const LUCKY_MULTIPLIERS: [i128; 6] = [0, 2, 5, 20, 80, 200];
/// A player may reclaim an unsettled bet after this long.
pub const REFUND_DELAY_SECS: u64 = 86_400;
const TTL_THRESHOLD: u32 = 17_280; // ~1 day
const TTL_EXTEND: u32 = 518_400; // ~30 days

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum DiceError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidGuess = 3,
    GameNotFound = 4,
    NotHouse = 5,
    WrongPhase = 6,
    CommitMismatch = 7,
    InsufficientBet = 8,
    NoHouseCommit = 9,
    NotPlayer = 10,
    NotExpired = 11,
    Overflow = 12,
    BetTooLarge = 13,
    InvalidBetType = 14,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum GameStatus {
    /// Bet escrowed, waiting for the player to reveal their secret.
    WaitingForPlayerReveal,
    /// Player revealed, waiting for the house to reveal and settle.
    WaitingForHouseReveal,
    Settled,
    Refunded,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Game {
    pub id: u64,
    pub player: Address,
    pub bet_amount: i128,
    pub bet_type: u32,
    pub player_guess: u32,
    pub player_commit: BytesN<32>,
    pub house_commit: BytesN<32>,
    pub status: GameStatus,
    pub roll: u32,
    pub roll_two: u32,
    pub payout: i128,
    pub created_at: u64,
    pub token: Address,
    pub picks: Vec<u32>,
    pub draws: Vec<u32>,
}

#[contracttype]
pub enum DataKey {
    House,
    Token,
    UsdcToken,
    Game(u64),
    GameCount,
    HouseCommit,
    Jackpot(Address),
    Streak(Address, Address),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HouseCommitted {
    #[topic]
    pub house: Address,
    pub commit: BytesN<32>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BetPlaced {
    #[topic]
    pub game_id: u64,
    pub player: Address,
    pub bet_amount: i128,
    pub bet_type: u32,
    pub player_guess: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PlayerRevealed {
    #[topic]
    pub game_id: u64,
    pub player: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Settled {
    #[topic]
    pub game_id: u64,
    pub player: Address,
    pub bet_type: u32,
    pub roll: u32,
    pub roll_two: u32,
    pub payout: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Refunded {
    #[topic]
    pub game_id: u64,
    pub player: Address,
}

#[contract]
pub struct TrueRoll;

#[contractimpl]
impl TrueRoll {
    /// Bind the contract to a house address and the token used for bets.
    pub fn initialize(env: Env, house: Address, token: Address) -> Result<(), DiceError> {
        house.require_auth();
        if env.storage().instance().has(&DataKey::House) {
            return Err(DiceError::AlreadyInitialized);
        }
        env.storage().instance().set(&DataKey::House, &house);
        env.storage().instance().set(&DataKey::Token, &token);
        env.storage().instance().set(&DataKey::GameCount, &0u64);
        Ok(())
    }

    /// Publish the hash of the house secret used for the next bet.
    ///
    /// The house must commit before a bet is placed, so it cannot pick a secret
    /// after seeing the player's guess.
    pub fn house_commit(env: Env, house: Address, commit: BytesN<32>) -> Result<(), DiceError> {
        house.require_auth();
        if read_house(&env)? != house {
            return Err(DiceError::NotHouse);
        }
        env.storage().instance().set(&DataKey::HouseCommit, &commit);
        bump_instance(&env);
        HouseCommitted { house, commit }.publish(&env);
        Ok(())
    }

    /// Register the second accepted token (testnet USDC Soroban asset contract).
    pub fn set_usdc_token(env: Env, house: Address, token: Address) -> Result<(), DiceError> {
        house.require_auth();
        if read_house(&env)? != house {
            return Err(DiceError::NotHouse);
        }
        env.storage().instance().set(&DataKey::UsdcToken, &token);
        bump_instance(&env);
        Ok(())
    }

    /// Escrow a bet in the default token (XLM).
    pub fn place_bet(
        env: Env,
        player: Address,
        bet_amount: i128,
        bet_type: u32,
        player_guess: u32,
        player_commit: BytesN<32>,
    ) -> Result<u64, DiceError> {
        let token = read_token(&env)?;
        place_bet_inner(
            &env,
            player,
            bet_amount,
            bet_type,
            player_guess,
            player_commit,
            token,
        )
    }

    /// Escrow a bet in the registered USDC token.
    pub fn place_bet_usdc(
        env: Env,
        player: Address,
        bet_amount: i128,
        bet_type: u32,
        player_guess: u32,
        player_commit: BytesN<32>,
    ) -> Result<u64, DiceError> {
        let token = read_usdc_token(&env)?;
        place_bet_inner(
            &env,
            player,
            bet_amount,
            bet_type,
            player_guess,
            player_commit,
            token,
        )
    }

    /// Place a bet and reveal the player secret in one call (one wallet signature).
    /// Safe because the house committed its own secret before this call.
    pub fn place_bet_reveal(
        env: Env,
        player: Address,
        bet_amount: i128,
        bet_type: u32,
        player_guess: u32,
        player_secret: BytesN<32>,
    ) -> Result<u64, DiceError> {
        let commit = sha256(&env, &player_secret);
        let game_id = Self::place_bet(
            env.clone(),
            player.clone(),
            bet_amount,
            bet_type,
            player_guess,
            commit,
        )?;
        let mut game = read_game(&env, game_id)?;
        game.status = GameStatus::WaitingForHouseReveal;
        write_game(&env, &game);
        env.storage()
            .persistent()
            .set(&SecretKey::PlayerSecret(game_id), &player_secret);
        PlayerRevealed { game_id, player }.publish(&env);
        Ok(game_id)
    }

    /// Place and reveal in one call, paying with the registered USDC token.
    pub fn place_bet_reveal_usdc(
        env: Env,
        player: Address,
        bet_amount: i128,
        bet_type: u32,
        player_guess: u32,
        player_secret: BytesN<32>,
    ) -> Result<u64, DiceError> {
        let commit = sha256(&env, &player_secret);
        let token = read_usdc_token(&env)?;
        let game_id = place_bet_inner(
            &env,
            player.clone(),
            bet_amount,
            bet_type,
            player_guess,
            commit,
            token,
        )?;
        let mut game = read_game(&env, game_id)?;
        game.status = GameStatus::WaitingForHouseReveal;
        write_game(&env, &game);
        env.storage()
            .persistent()
            .set(&SecretKey::PlayerSecret(game_id), &player_secret);
        PlayerRevealed { game_id, player }.publish(&env);
        Ok(game_id)
    }

    /// Lucky 100 multi-pick: pick 1-5 distinct numbers from 0..99, one signature.
    pub fn place_bet_reveal_lucky(
        env: Env,
        player: Address,
        bet_amount: i128,
        picks: Vec<u32>,
        player_secret: BytesN<32>,
    ) -> Result<u64, DiceError> {
        let commit = sha256(&env, &player_secret);
        let token = read_token(&env)?;
        let game_id = place_bet_with_picks(
            &env,
            player.clone(),
            bet_amount,
            BET_LUCKY,
            picks.len(),
            commit,
            token,
            picks,
        )?;
        let mut game = read_game(&env, game_id)?;
        game.status = GameStatus::WaitingForHouseReveal;
        write_game(&env, &game);
        env.storage()
            .persistent()
            .set(&SecretKey::PlayerSecret(game_id), &player_secret);
        PlayerRevealed { game_id, player }.publish(&env);
        Ok(game_id)
    }

    /// Lucky 100 multi-pick paid in the registered USDC token, one signature.
    pub fn place_bet_reveal_lucky_usdc(
        env: Env,
        player: Address,
        bet_amount: i128,
        picks: Vec<u32>,
        player_secret: BytesN<32>,
    ) -> Result<u64, DiceError> {
        let commit = sha256(&env, &player_secret);
        let token = read_usdc_token(&env)?;
        let game_id = place_bet_with_picks(
            &env,
            player.clone(),
            bet_amount,
            BET_LUCKY,
            picks.len(),
            commit,
            token,
            picks,
        )?;
        let mut game = read_game(&env, game_id)?;
        game.status = GameStatus::WaitingForHouseReveal;
        write_game(&env, &game);
        env.storage()
            .persistent()
            .set(&SecretKey::PlayerSecret(game_id), &player_secret);
        PlayerRevealed { game_id, player }.publish(&env);
        Ok(game_id)
    }

    /// The player proves their secret matches the bet commitment.
    pub fn reveal_player(
        env: Env,
        player: Address,
        game_id: u64,
        player_secret: BytesN<32>,
    ) -> Result<(), DiceError> {
        player.require_auth();
        let mut game = read_game(&env, game_id)?;

        if game.player != player {
            return Err(DiceError::NotPlayer);
        }
        if game.status != GameStatus::WaitingForPlayerReveal {
            return Err(DiceError::WrongPhase);
        }
        if sha256(&env, &player_secret) != game.player_commit {
            return Err(DiceError::CommitMismatch);
        }

        // Bind the revealed secret to the game without exposing it publicly.
        game.status = GameStatus::WaitingForHouseReveal;
        write_game(&env, &game);
        env.storage()
            .persistent()
            .set(&SecretKey::PlayerSecret(game_id), &player_secret);
        PlayerRevealed {
            game_id,
            player: game.player,
        }
        .publish(&env);
        Ok(())
    }

    /// The house reveals its secret; the contract settles the bet immediately.
    pub fn reveal_house(
        env: Env,
        house: Address,
        game_id: u64,
        house_secret: BytesN<32>,
    ) -> Result<u32, DiceError> {
        house.require_auth();
        if read_house(&env)? != house {
            return Err(DiceError::NotHouse);
        }
        let mut game = read_game(&env, game_id)?;
        if game.status != GameStatus::WaitingForHouseReveal {
            return Err(DiceError::WrongPhase);
        }
        if sha256(&env, &house_secret) != game.house_commit {
            return Err(DiceError::CommitMismatch);
        }

        let player_secret: BytesN<32> = env
            .storage()
            .persistent()
            .get(&SecretKey::PlayerSecret(game_id))
            .ok_or(DiceError::WrongPhase)?;

        let (d1, d2) = combine_dice(&player_secret, &house_secret);
        let seed = xor_bytes(&player_secret, &house_secret);
        let sum = d1 + d2;
        let mut roll = d1;
        let mut roll_two = d2;
        let mut is_push = false;
        let mut draws: Vec<u32> = Vec::new(&env);
        let (mut payout, won) = match game.bet_type {
            BET_EXACT => (
                if d1 == game.player_guess {
                    game.bet_amount
                        .checked_mul(PAYOUT_MULTIPLIER)
                        .ok_or(DiceError::Overflow)?
                } else {
                    0
                },
                d1 == game.player_guess,
            ),
            BET_LOW => (
                if d1 <= 3 {
                    checked_mul_div(game.bet_amount, 19, 10)?
                } else {
                    0
                },
                d1 <= 3,
            ),
            BET_HIGH => (
                if d1 >= 4 {
                    checked_mul_div(game.bet_amount, 19, 10)?
                } else {
                    0
                },
                d1 >= 4,
            ),
            BET_SUM => (
                if sum == game.player_guess {
                    game.bet_amount
                        .checked_mul(sum_multiplier(sum))
                        .ok_or(DiceError::Overflow)?
                } else {
                    0
                },
                sum == game.player_guess,
            ),
            BET_COIN => {
                let side = seed_u32(&seed, 8) & 1;
                roll = side;
                roll_two = 0;
                if side == game.player_guess {
                    (
                        game.bet_amount.checked_mul(2).ok_or(DiceError::Overflow)?,
                        true,
                    )
                } else {
                    (0, false)
                }
            }
            BET_WAR => {
                let player_card = (seed_u32(&seed, 8) % 13) + 1;
                let house_card = (seed_u32(&seed, 12) % 13) + 1;
                roll = player_card;
                roll_two = house_card;
                if player_card == house_card {
                    is_push = true;
                    (game.bet_amount, false)
                } else {
                    let player_wins = (game.player_guess == 1 && player_card > house_card)
                        || (game.player_guess == 0 && player_card < house_card);
                    if player_wins {
                        (
                            game.bet_amount.checked_mul(2).ok_or(DiceError::Overflow)?,
                            true,
                        )
                    } else {
                        (0, false)
                    }
                }
            }
            BET_RPS => {
                let house_move = seed_u32(&seed, 8) % 3;
                roll = game.player_guess;
                roll_two = house_move;
                if house_move == game.player_guess {
                    is_push = true;
                    (game.bet_amount, false)
                } else if (game.player_guess + 2) % 3 == house_move {
                    (checked_mul_div(game.bet_amount, 29, 10)?, true)
                } else {
                    (0, false)
                }
            }
            BET_PLINKO => {
                let bin = (seed_u32(&seed, 8) & 0xff).count_ones();
                roll = bin;
                roll_two = 0;
                let mult_tenths = plinko_tenths(bin);
                let amount = checked_mul_div(game.bet_amount, mult_tenths, 10)?;
                (amount, amount > 0)
            }
            BET_WHEEL => {
                let segment = seed_u32(&seed, 8) % 12;
                roll = segment;
                roll_two = 0;
                let mult_tenths = wheel_tenths(segment);
                let amount = checked_mul_div(game.bet_amount, mult_tenths, 10)?;
                (amount, amount > 0)
            }
            BET_CRASH => {
                let u = seed_u32(&seed, 8) as u64;
                let denom = (u32::MAX as u64 + 1) - u; // 1..=2^32
                let raw = 97u64 * (1u64 << 32) / denom;
                let crash_x100 = raw.clamp(100, 100_000) as u32;
                roll = game.player_guess;
                roll_two = crash_x100;
                let target_x100 = (game.player_guess as u64) * 10;
                if crash_x100 as u64 >= target_x100 {
                    (
                        checked_mul_div(game.bet_amount, game.player_guess as i128, 10)?,
                        true,
                    )
                } else {
                    (0, false)
                }
            }
            BET_MINES => {
                let mask = mine_mask(&seed);
                let (t0, t1, t2) = mine_picks(game.player_guess);
                let hits = count_mines(mask, t0) + count_mines(mask, t1) + count_mines(mask, t2);
                roll = mask;
                roll_two = 3 - hits;
                if hits == 0 {
                    (checked_mul_div(game.bet_amount, 19, 10)?, true)
                } else {
                    (0, false)
                }
            }
            BET_LOTTO => {
                let draw = seed_u32(&seed, 8) % 100;
                roll = draw;
                roll_two = 0;
                if draw == game.player_guess {
                    (checked_mul_div(game.bet_amount, 90, 1)?, true)
                } else {
                    (0, false)
                }
            }
            BET_ROULETTE => {
                let spin = seed_u32(&seed, 8) % 37;
                roll = spin;
                roll_two = 0;
                let guess = game.player_guess;
                let red = matches!(
                    spin,
                    1 | 3
                        | 5
                        | 7
                        | 9
                        | 12
                        | 14
                        | 16
                        | 18
                        | 19
                        | 21
                        | 23
                        | 25
                        | 27
                        | 30
                        | 32
                        | 34
                        | 36
                );
                let won_bet = if guess <= 36 {
                    spin == guess
                } else if guess == 37 {
                    red
                } else if guess == 38 {
                    spin != 0 && !red
                } else if guess == 39 {
                    spin != 0 && spin.is_multiple_of(2)
                } else if guess == 40 {
                    spin != 0 && !spin.is_multiple_of(2)
                } else if guess == 41 {
                    (1..=18).contains(&spin)
                } else if guess == 42 {
                    (19..=36).contains(&spin)
                } else {
                    false
                };
                if won_bet {
                    let factor = if guess <= 36 { 36 } else { 2 };
                    (checked_mul_div(game.bet_amount, factor, 1)?, true)
                } else {
                    (0, false)
                }
            }
            BET_LUCKY => {
                let picks_drawn = lucky_draws(&env, &seed);
                let mut matches_count: u32 = 0;
                let mut i: u32 = 0;
                while i < game.picks.len() {
                    if let Some(pick) = game.picks.get(i) {
                        if picks_drawn.contains(pick) {
                            matches_count += 1;
                        }
                    }
                    i += 1;
                }
                draws = picks_drawn;
                roll = matches_count;
                roll_two = game.picks.len();
                let mult = LUCKY_MULTIPLIERS[matches_count as usize];
                if mult > 0 {
                    (checked_mul_div(game.bet_amount, mult, 1)?, true)
                } else {
                    (0, false)
                }
            }
            _ => return Err(DiceError::InvalidBetType),
        };

        // Each bet token (XLM table, USDC table) has its own jackpot and streaks.
        let jackpot_key = DataKey::Jackpot(game.token.clone());
        let streak_key = DataKey::Streak(game.token.clone(), game.player.clone());
        let mut jackpot: i128 = env.storage().instance().get(&jackpot_key).unwrap_or(0);

        if won {
            // Any winning game extends the streak; pushes leave it untouched.
            if !is_push {
                let streak: u32 = env.storage().instance().get(&streak_key).unwrap_or(0);
                let next = streak.saturating_add(1);
                if next >= STREAK_FOR_JACKPOT && jackpot > 0 {
                    payout = payout.checked_add(jackpot).ok_or(DiceError::Overflow)?;
                    jackpot = 0;
                    env.storage().instance().set(&streak_key, &0u32);
                } else {
                    env.storage().instance().set(&streak_key, &next);
                }
            }
        } else if !is_push && payout == 0 {
            env.storage().instance().set(&streak_key, &0u32);
            jackpot = jackpot
                .checked_add(checked_mul_div(game.bet_amount, JACKPOT_BPS, 10_000)?)
                .ok_or(DiceError::Overflow)?;
        }
        env.storage().instance().set(&jackpot_key, &jackpot);

        if payout > 0 {
            let token = token::Client::new(&env, &game.token);
            token.transfer(&env.current_contract_address(), &game.player, &payout);
        }

        game.roll = roll;
        game.roll_two = roll_two;
        game.draws = draws;
        game.payout = payout;
        game.status = GameStatus::Settled;
        write_game(&env, &game);
        env.storage()
            .persistent()
            .remove(&SecretKey::PlayerSecret(game_id));

        Settled {
            game_id,
            player: game.player,
            bet_type: game.bet_type,
            roll,
            roll_two,
            payout,
        }
        .publish(&env);
        Ok(roll)
    }

    /// Reclaim the bet if the game was never settled.
    pub fn refund(env: Env, player: Address, game_id: u64) -> Result<(), DiceError> {
        player.require_auth();
        let mut game = read_game(&env, game_id)?;
        if game.player != player {
            return Err(DiceError::NotPlayer);
        }
        if game.status == GameStatus::Settled || game.status == GameStatus::Refunded {
            return Err(DiceError::WrongPhase);
        }
        if env.ledger().timestamp() < game.created_at.saturating_add(REFUND_DELAY_SECS) {
            return Err(DiceError::NotExpired);
        }

        let token = token::Client::new(&env, &game.token);
        token.transfer(
            &env.current_contract_address(),
            &game.player,
            &game.bet_amount,
        );

        game.status = GameStatus::Refunded;
        write_game(&env, &game);
        env.storage()
            .persistent()
            .remove(&SecretKey::PlayerSecret(game_id));
        Refunded {
            game_id,
            player: game.player,
        }
        .publish(&env);
        Ok(())
    }

    pub fn get_game(env: Env, game_id: u64) -> Option<Game> {
        env.storage().persistent().get(&DataKey::Game(game_id))
    }

    pub fn get_game_count(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::GameCount)
            .unwrap_or(0)
    }

    pub fn get_house(env: Env) -> Result<Address, DiceError> {
        read_house(&env)
    }

    pub fn get_token(env: Env) -> Result<Address, DiceError> {
        read_token(&env)
    }

    pub fn get_usdc_token(env: Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::UsdcToken)
    }

    pub fn get_house_commit(env: Env) -> Option<BytesN<32>> {
        env.storage().instance().get(&DataKey::HouseCommit)
    }

    pub fn payout_multiplier(_env: Env) -> i128 {
        PAYOUT_MULTIPLIER
    }

    pub fn max_bet(_env: Env) -> i128 {
        MAX_BET
    }

    /// Jackpot for one table, keyed by the bet token (XLM SAC or USDC SAC).
    pub fn get_jackpot(env: Env, token: Address) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::Jackpot(token))
            .unwrap_or(0)
    }

    /// Win streak for one player on one table, keyed by the bet token.
    pub fn get_streak(env: Env, token: Address, player: Address) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::Streak(token, player))
            .unwrap_or(0)
    }

    /// Total payout multiple for a two-dice sum guess (2-12).
    pub fn sum_multiplier(guess: u32) -> i128 {
        sum_multiplier(guess)
    }
}

#[contracttype]
pub enum SecretKey {
    PlayerSecret(u64),
}

fn read_house(env: &Env) -> Result<Address, DiceError> {
    env.storage()
        .instance()
        .get(&DataKey::House)
        .ok_or(DiceError::NotInitialized)
}

fn read_token(env: &Env) -> Result<Address, DiceError> {
    env.storage()
        .instance()
        .get(&DataKey::Token)
        .ok_or(DiceError::NotInitialized)
}

fn read_usdc_token(env: &Env) -> Result<Address, DiceError> {
    env.storage()
        .instance()
        .get(&DataKey::UsdcToken)
        .ok_or(DiceError::NotInitialized)
}

#[allow(clippy::too_many_arguments)]
fn place_bet_inner(
    env: &Env,
    player: Address,
    bet_amount: i128,
    bet_type: u32,
    player_guess: u32,
    player_commit: BytesN<32>,
    token_address: Address,
) -> Result<u64, DiceError> {
    place_bet_with_picks(
        env,
        player,
        bet_amount,
        bet_type,
        player_guess,
        player_commit,
        token_address,
        Vec::new(env),
    )
}

#[allow(clippy::too_many_arguments)]
fn place_bet_with_picks(
    env: &Env,
    player: Address,
    bet_amount: i128,
    bet_type: u32,
    player_guess: u32,
    player_commit: BytesN<32>,
    token_address: Address,
    picks: Vec<u32>,
) -> Result<u64, DiceError> {
    player.require_auth();
    match bet_type {
        BET_EXACT => {
            if !(1..=6).contains(&player_guess) {
                return Err(DiceError::InvalidGuess);
            }
        }
        BET_LOW | BET_HIGH => {}
        BET_SUM => {
            if !(2..=12).contains(&player_guess) {
                return Err(DiceError::InvalidGuess);
            }
        }
        BET_COIN | BET_WAR => {
            if player_guess > 1 {
                return Err(DiceError::InvalidGuess);
            }
        }
        BET_RPS => {
            if player_guess > 2 {
                return Err(DiceError::InvalidGuess);
            }
        }
        BET_PLINKO | BET_WHEEL => {
            if player_guess != 0 {
                return Err(DiceError::InvalidGuess);
            }
        }
        BET_CRASH => {
            if !(11..=100).contains(&player_guess) {
                return Err(DiceError::InvalidGuess);
            }
        }
        BET_MINES => {
            if !valid_mine_picks(player_guess) {
                return Err(DiceError::InvalidGuess);
            }
        }
        BET_LOTTO => {
            if player_guess >= 100 {
                return Err(DiceError::InvalidGuess);
            }
        }
        BET_ROULETTE => {
            if player_guess > 42 {
                return Err(DiceError::InvalidGuess);
            }
        }
        BET_LUCKY => {
            if picks.is_empty() || picks.len() > 5 {
                return Err(DiceError::InvalidGuess);
            }
            let mut i: u32 = 0;
            while i < picks.len() {
                let pick = picks.get(i).ok_or(DiceError::InvalidGuess)?;
                if pick >= 100 {
                    return Err(DiceError::InvalidGuess);
                }
                let mut j: u32 = 0;
                while j < i {
                    if picks.get(j) == Some(pick) {
                        return Err(DiceError::InvalidGuess);
                    }
                    j += 1;
                }
                i += 1;
            }
            if bet_amount > 100_000_000 {
                return Err(DiceError::BetTooLarge);
            }
        }
        _ => return Err(DiceError::InvalidBetType),
    }
    if bet_amount < MIN_BET {
        return Err(DiceError::InsufficientBet);
    }
    if bet_amount > MAX_BET {
        return Err(DiceError::BetTooLarge);
    }
    let house_commit: BytesN<32> = env
        .storage()
        .instance()
        .get(&DataKey::HouseCommit)
        .ok_or(DiceError::NoHouseCommit)?;
    let token = token::Client::new(env, &token_address);
    token.transfer(&player, &env.current_contract_address(), &bet_amount);
    let mut count: u64 = env
        .storage()
        .instance()
        .get(&DataKey::GameCount)
        .unwrap_or(0);
    count += 1;
    let game = Game {
        id: count,
        player: player.clone(),
        bet_amount,
        bet_type,
        player_guess,
        player_commit,
        house_commit,
        status: GameStatus::WaitingForPlayerReveal,
        roll: 0,
        roll_two: 0,
        payout: 0,
        created_at: env.ledger().timestamp(),
        token: token_address,
        picks,
        draws: Vec::new(env),
    };
    write_game(env, &game);
    env.storage().instance().set(&DataKey::GameCount, &count);
    bump_instance(env);
    BetPlaced {
        game_id: count,
        player,
        bet_amount,
        bet_type,
        player_guess,
    }
    .publish(env);
    Ok(count)
}

fn read_game(env: &Env, game_id: u64) -> Result<Game, DiceError> {
    env.storage()
        .persistent()
        .get(&DataKey::Game(game_id))
        .ok_or(DiceError::GameNotFound)
}

fn write_game(env: &Env, game: &Game) {
    let key = DataKey::Game(game.id);
    env.storage().persistent().set(&key, game);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
}

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
}

fn sha256(env: &Env, secret: &BytesN<32>) -> BytesN<32> {
    env.crypto()
        .sha256(&Bytes::from_array(env, &secret.to_array()))
        .to_bytes()
}

/// Two dice from XOR(player_secret, house_secret): bytes 0..4 and 4..8, each % 6 + 1.
fn combine_dice(player_secret: &BytesN<32>, house_secret: &BytesN<32>) -> (u32, u32) {
    let a = player_secret.to_array();
    let b = house_secret.to_array();
    let die = |offset: usize| {
        let mut seed = [0u8; 4];
        for i in 0..4 {
            seed[i] = a[offset + i] ^ b[offset + i];
        }
        (u32::from_be_bytes(seed) % 6) + 1
    };
    (die(0), die(4))
}

/// Payout multiple for a two-dice sum, roughly 96% RTP.
fn sum_multiplier(guess: u32) -> i128 {
    match guess {
        2 | 12 => 34,
        3 | 11 => 17,
        4 | 10 => 11,
        5 | 9 => 8,
        6 | 8 => 6,
        7 => 5,
        _ => 0,
    }
}

/// 32-byte XOR of the player and house secrets, used by the arcade games.
fn xor_bytes(a: &BytesN<32>, b: &BytesN<32>) -> [u8; 32] {
    let x = a.to_array();
    let y = b.to_array();
    let mut out = [0u8; 32];
    for i in 0..32 {
        out[i] = x[i] ^ y[i];
    }
    out
}

/// Five distinct numbers 0..=99 from the seed's six 4-byte windows, with a
/// deterministic fallback when those windows collide.
fn lucky_draws(env: &Env, seed: &[u8; 32]) -> Vec<u32> {
    let mut picks_drawn: Vec<u32> = Vec::new(env);
    let mut tries: u32 = 0;
    while picks_drawn.len() < 5 {
        // seed[8..32] holds six non-overlapping 4-byte windows.
        let candidate = seed_u32(seed, 8 + ((tries % 6) as usize) * 4) % 100;
        if !picks_drawn.contains(candidate) {
            picks_drawn.push_back(candidate);
        }
        tries += 1;
        if tries > 200 {
            let mut fallback = (picks_drawn.len() * 17 + 3) % 100;
            while picks_drawn.contains(fallback) {
                fallback = (fallback + 1) % 100;
            }
            picks_drawn.push_back(fallback);
        }
    }
    picks_drawn
}

fn seed_u32(seed: &[u8; 32], offset: usize) -> u32 {
    u32::from_be_bytes([
        seed[offset],
        seed[offset + 1],
        seed[offset + 2],
        seed[offset + 3],
    ])
}

fn mine_picks(packed: u32) -> (u32, u32, u32) {
    (packed & 31, (packed >> 5) & 31, (packed >> 10) & 31)
}

fn valid_mine_picks(packed: u32) -> bool {
    if packed >> 15 != 0 {
        return false;
    }
    let (a, b, c) = mine_picks(packed);
    a < 25 && b < 25 && c < 25 && a != b && a != c && b != c
}

fn count_mines(mask: u32, tile: u32) -> u32 {
    (mask >> tile) & 1
}

/// Five distinct mine tiles from the seed, linear probing on collisions.
fn mine_mask(seed: &[u8; 32]) -> u32 {
    let mut mask = 0u32;
    let mut placed = 0u32;
    let mut attempt = 0usize;
    while placed < 5 {
        let raw = seed_u32(seed, 8 + (attempt % 6) * 4) % 25;
        let mut tile = raw;
        while (mask >> tile) & 1 == 1 {
            tile = (tile + 1) % 25;
        }
        mask |= 1 << tile;
        placed += 1;
        attempt += 1;
    }
    mask
}

/// Plinko multipliers in tenths for bins 0..=8 (roughly 99% RTP).
fn plinko_tenths(bin: u32) -> i128 {
    match bin {
        0 | 8 => 130,
        1 | 7 => 30,
        2 | 6 => 13,
        3 | 5 => 7,
        _ => 4,
    }
}

/// Lucky Wheel multipliers in tenths for 12 segments (roughly 99% RTP).
fn wheel_tenths(segment: u32) -> i128 {
    match segment {
        1 => 15,
        3 => 20,
        4 => 12,
        6 => 30,
        8 => 12,
        10 => 30,
        _ => 0,
    }
}

fn checked_mul_div(value: i128, mul: i128, div: i128) -> Result<i128, DiceError> {
    let scaled = value.checked_mul(mul).ok_or(DiceError::Overflow)?;
    if scaled < 0 || div == 0 {
        return Err(DiceError::Overflow);
    }
    Ok(scaled / div)
}

#[cfg(test)]
mod test;
