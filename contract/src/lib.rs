#![no_std]
// The generated token client takes MuxedAddress, so the reference is required.
#![allow(clippy::needless_borrows_for_generic_args)]
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Bytes,
    BytesN, Env,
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
}

#[contracttype]
pub enum DataKey {
    House,
    Token,
    Game(u64),
    GameCount,
    HouseCommit,
    Jackpot,
    Streak(Address),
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

    /// Escrow a bet against the currently published house commitment.
    pub fn place_bet(
        env: Env,
        player: Address,
        bet_amount: i128,
        bet_type: u32,
        player_guess: u32,
        player_commit: BytesN<32>,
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

        let token = token::Client::new(&env, &read_token(&env)?);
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
        };
        write_game(&env, &game);
        env.storage().instance().set(&DataKey::GameCount, &count);
        bump_instance(&env);

        BetPlaced {
            game_id: count,
            player,
            bet_amount,
            bet_type,
            player_guess,
        }
        .publish(&env);
        Ok(count)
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

        let (roll, roll_two) = combine_dice(&player_secret, &house_secret);
        let sum = roll + roll_two;
        let (mut payout, won) = match game.bet_type {
            BET_EXACT => (
                if roll == game.player_guess {
                    game.bet_amount
                        .checked_mul(PAYOUT_MULTIPLIER)
                        .ok_or(DiceError::Overflow)?
                } else {
                    0
                },
                roll == game.player_guess,
            ),
            BET_LOW => (
                if roll <= 3 {
                    checked_mul_div(game.bet_amount, 19, 10)?
                } else {
                    0
                },
                roll <= 3,
            ),
            BET_HIGH => (
                if roll >= 4 {
                    checked_mul_div(game.bet_amount, 19, 10)?
                } else {
                    0
                },
                roll >= 4,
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
            _ => return Err(DiceError::InvalidBetType),
        };

        let mut jackpot: i128 = env.storage().instance().get(&DataKey::Jackpot).unwrap_or(0);

        if won {
            if game.bet_type == BET_EXACT {
                let streak: u32 = env
                    .storage()
                    .instance()
                    .get(&DataKey::Streak(game.player.clone()))
                    .unwrap_or(0);
                let next = streak.saturating_add(1);
                if next >= STREAK_FOR_JACKPOT && jackpot > 0 {
                    payout = payout.checked_add(jackpot).ok_or(DiceError::Overflow)?;
                    jackpot = 0;
                    env.storage()
                        .instance()
                        .set(&DataKey::Streak(game.player.clone()), &0u32);
                } else {
                    env.storage()
                        .instance()
                        .set(&DataKey::Streak(game.player.clone()), &next);
                }
            }
        } else {
            if game.bet_type == BET_EXACT {
                env.storage()
                    .instance()
                    .set(&DataKey::Streak(game.player.clone()), &0u32);
            }
            jackpot = jackpot
                .checked_add(checked_mul_div(game.bet_amount, JACKPOT_BPS, 10_000)?)
                .ok_or(DiceError::Overflow)?;
        }
        env.storage().instance().set(&DataKey::Jackpot, &jackpot);

        if payout > 0 {
            let token = token::Client::new(&env, &read_token(&env)?);
            token.transfer(&env.current_contract_address(), &game.player, &payout);
        }

        game.roll = roll;
        game.roll_two = roll_two;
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

        let token = token::Client::new(&env, &read_token(&env)?);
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

    pub fn get_house_commit(env: Env) -> Option<BytesN<32>> {
        env.storage().instance().get(&DataKey::HouseCommit)
    }

    pub fn payout_multiplier(_env: Env) -> i128 {
        PAYOUT_MULTIPLIER
    }

    pub fn max_bet(_env: Env) -> i128 {
        MAX_BET
    }

    pub fn get_jackpot(env: Env) -> i128 {
        env.storage().instance().get(&DataKey::Jackpot).unwrap_or(0)
    }

    pub fn get_streak(env: Env, player: Address) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::Streak(player))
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

fn checked_mul_div(value: i128, mul: i128, div: i128) -> Result<i128, DiceError> {
    let scaled = value.checked_mul(mul).ok_or(DiceError::Overflow)?;
    if scaled < 0 || div == 0 {
        return Err(DiceError::Overflow);
    }
    Ok(scaled / div)
}

#[cfg(test)]
mod test;
