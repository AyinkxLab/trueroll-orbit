// Renders a shareable 1080x1080 PNG card on a canvas and triggers a download.
export const shareCardDataUrl = ({ title, outcome, won, payout, gameId }) => {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1080;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const bg = ctx.createLinearGradient(0, 0, 1080, 1080);
  bg.addColorStop(0, "#0a140c");
  bg.addColorStop(1, "#060a07");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1080);

  const glow = ctx.createRadialGradient(180, 120, 0, 180, 120, 700);
  glow.addColorStop(0, "rgba(184,242,109,0.22)");
  glow.addColorStop(1, "rgba(184,242,109,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1080, 1080);

  ctx.strokeStyle = "rgba(184,242,109,0.25)";
  ctx.lineWidth = 3;
  ctx.strokeRect(48, 48, 984, 984);

  ctx.fillStyle = "#8ba392";
  ctx.font = "800 34px sans-serif";
  ctx.fillText(title.toUpperCase(), 96, 140);

  ctx.fillStyle = "#b8f26d";
  ctx.font = "900 72px sans-serif";
  ctx.fillText("TRUEROLL", 96, 238);

  ctx.fillStyle = "#ffffff";
  ctx.font = "900 96px sans-serif";
  ctx.fillText(`GAME #${gameId}`, 96, 420);

  ctx.font = "700 54px sans-serif";
  ctx.fillStyle = "#e6f2e9";
  const words = String(outcome).split(" ");
  let line = "";
  let y = 520;
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > 860) {
      ctx.fillText(line, 96, y);
      y += 70;
      line = word;
    } else {
      line = next;
    }
  }
  if (line) ctx.fillText(line, 96, y);

  ctx.font = "900 110px sans-serif";
  ctx.fillStyle = won ? "#b8f26d" : "#8ba392";
  ctx.fillText(won ? `+${payout} XLM` : "TRY AGAIN", 96, y + 210);

  ctx.font = "700 32px sans-serif";
  ctx.fillStyle = "#8ba392";
  ctx.fillText("Provably fair dice on Stellar Testnet", 96, 940);
  ctx.fillStyle = "#b8f26d";
  ctx.fillText("ayinkxlab.github.io/trueroll-orbit", 96, 992);

  return canvas.toDataURL("image/png");
};

export const downloadShareCard = (payload) => {
  const dataUrl = shareCardDataUrl(payload);
  if (!dataUrl) return false;
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = `trueroll-game-${payload.gameId}.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  return true;
};
