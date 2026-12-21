import { motion } from "framer-motion";

const PIPS = {
  1: [5],
  2: [1, 9],
  3: [1, 5, 9],
  4: [1, 3, 7, 9],
  5: [1, 3, 5, 7, 9],
  6: [1, 3, 4, 6, 7, 9],
};

/** Cube rotation that brings each pip face to the front (1 faces the viewer). */
const FACE_ROTATION = {
  1: { x: 0, y: 0 },
  2: { x: -90, y: 0 },
  3: { x: 0, y: -90 },
  4: { x: 0, y: 90 },
  5: { x: 90, y: 0 },
  6: { x: 0, y: 180 },
};

const DieFace = ({ face }) => (
  <div className={`die-cube-face die-cube-face-${face}`}>
    {Array.from({ length: 9 }, (_, i) => (
      <span key={i} className={PIPS[face].includes(i + 1) ? "pip on" : "pip"} />
    ))}
  </div>
);

const Die = ({ value, rolling, delay = 0 }) => {
  const face = !rolling && value >= 1 && value <= 6 ? value : null;
  const rot = face ? FACE_ROTATION[face] : null;
  const wait = delay / 1000;
  return (
    <div className="die-scene" aria-hidden="true">
      <motion.div
        className="die-shadow"
        animate={
          rolling
            ? { scaleX: [1, 0.55, 1], opacity: [0.6, 0.2, 0.6] }
            : { scaleX: 1, opacity: 0.6 }
        }
        transition={
          rolling
            ? { duration: 1.2, repeat: Infinity, ease: "easeInOut", delay: wait }
            : { duration: 0.3 }
        }
      />
      {rolling ? (
        <motion.div
          key="rolling"
          className="die-cube"
          animate={{
            rotateX: [0, 200, 380, 560, 720],
            rotateY: [0, 260, 480, 700, 900],
            rotateZ: [0, 35, -25, 25, 0],
            y: [0, -46, -4, -28, 0],
          }}
          transition={{
            duration: 1.2,
            repeat: Infinity,
            ease: "easeInOut",
            delay: wait,
          }}
        >
          {[1, 2, 3, 4, 5, 6].map((f) => (
            <DieFace key={f} face={f} />
          ))}
        </motion.div>
      ) : (
        <motion.div
          key={`landed-${face ?? "idle"}`}
          className="die-land"
          initial={face ? { y: -72, scale: 1.12 } : false}
          animate={face ? { y: [0, -16, 0, -5, 0], scale: 1 } : { y: 0, scale: 1 }}
          transition={
            face ? { duration: 0.75, delay: wait, ease: "easeOut" } : { duration: 0.2 }
          }
        >
          <motion.div
            className={`die-cube ${face ? "is-landed" : "is-idle"}`}
            initial={
              face ? { rotateX: rot.x + 720, rotateY: rot.y - 720, rotateZ: 0 } : false
            }
            animate={
              face
                ? { rotateX: rot.x, rotateY: rot.y, rotateZ: 0 }
                : { rotateX: -22, rotateY: -30, rotateZ: 0 }
            }
            transition={
              face
                ? { duration: 0.85, delay: wait, ease: [0.22, 1.15, 0.36, 1] }
                : { duration: 0.5, ease: "easeOut" }
            }
          >
            {[1, 2, 3, 4, 5, 6].map((f) => (
              <DieFace key={f} face={f} />
            ))}
          </motion.div>
        </motion.div>
      )}
    </div>
  );
};

/**
 * Dice on the table. While `rolling` the 3D cubes tumble; once the game is
 * settled they rotate onto the on-chain values. Two-dice sums show both dice,
 * single-die modes (Exact, Low, High) show one die.
 */
const DiceRoller = ({ rolling, roll, rollTwo, isSum, won, settled }) => (
  <div
    className={`dice-table ${rolling ? "dice-table-rolling" : ""} ${
      won && settled ? "dice-table-win" : ""
    } ${settled && !won ? "dice-table-lost" : ""}`}
  >
    <div className="dice-row">
      <Die value={roll} rolling={rolling} delay={0} />
      {isSum && <Die value={rollTwo} rolling={rolling} delay={140} />}
    </div>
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
