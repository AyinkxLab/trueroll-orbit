const PIPS = {
  1: [5],
  2: [1, 9],
  3: [1, 5, 9],
  4: [1, 3, 7, 9],
  5: [1, 3, 5, 7, 9],
  6: [1, 3, 4, 6, 7, 9],
};

const Die = ({ value, rolling, delay = 0, size = "lg" }) => {
  const face = rolling ? null : value >= 1 && value <= 6 ? value : null;
  return (
    <div
      className={`die-scene ${size === "sm" ? "die-scene-sm" : ""}`}
      aria-hidden="true"
      style={{ "--die-delay": `${delay}ms` }}
    >
      <div
        key={rolling ? "spin" : (face ?? "idle")}
        className={`die ${rolling ? "die-rolling" : ""} ${face ? "die-face" : "die-idle"}`}
      >
        {face ? (
          Array.from({ length: 9 }, (_, i) => (
            <span key={i} className={PIPS[face].includes(i + 1) ? "pip on" : "pip"} />
          ))
        ) : (
          <span className="die-question">?</span>
        )}
      </div>
    </div>
  );
};

/**
 * Two dice on the table. While `rolling` the cubes tumble; once the game is
 * settled they land on the on-chain values. Two-dice sums show both dice,
 * single-die modes show the first die prominently and the second dimmed.
 */
const DiceRoller = ({ rolling, roll, rollTwo, isSum, won, settled }) => (
  <div
    className={`dice-table ${rolling ? "dice-table-rolling" : ""} ${
      won && settled ? "dice-table-win" : ""
    } ${settled && !won ? "dice-table-lost" : ""}`}
  >
    <Die value={roll} rolling={rolling || !settled} delay={0} />
    <Die
      value={rollTwo}
      rolling={rolling || !settled}
      delay={120}
      size={isSum ? "lg" : "sm"}
    />
    {isSum && settled && (
      <div key={`sum-${roll}-${rollTwo}`} className="dice-sum-badge">
        SUM {roll + rollTwo}
      </div>
    )}
    {won && settled && (
      <div key={`win-${roll}-${rollTwo}`} className="confetti" aria-hidden="true">
        {Array.from({ length: 26 }, (_, i) => (
          <span key={i} style={{ "--i": i }} />
        ))}
      </div>
    )}
  </div>
);

export default DiceRoller;
