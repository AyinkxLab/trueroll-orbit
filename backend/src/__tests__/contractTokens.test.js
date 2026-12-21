const ContractService = require("../services/contract");

const games = [
  { id: 3, player: "GA", status: "Settled", token: "CXLM", betAmount: 100, payout: 0 },
  { id: 2, player: "GA", status: "Settled", token: "CUSDC", betAmount: 40, payout: 80 },
  { id: 1, player: "GB", status: "Settled", token: "CUSDC", betAmount: 10, payout: 0 },
];

const makeService = () => {
  const service = new ContractService({ contractId: "CTEST", server: {} });
  service.getGameCount = jest.fn().mockResolvedValue(games.length);
  service.getGame = jest
    .fn()
    .mockImplementation(async (id) => games.find((game) => game.id === id) ?? null);
  service.getHouseCommit = jest.fn().mockResolvedValue("abcd");
  service.getUsdcToken = jest.fn().mockResolvedValue("CUSDC");
  return service;
};

describe("token-separated contract reads", () => {
  it("filters the leaderboard by token", async () => {
    const service = makeService();
    const usdc = await service.getLeaderboard(50, "usdc");
    expect(usdc).toEqual([
      {
        player: "GA",
        games: 1,
        wins: 1,
        wageredStroops: 40,
        payoutStroops: 80,
        profitStroops: 40,
      },
      {
        player: "GB",
        games: 1,
        wins: 0,
        wageredStroops: 10,
        payoutStroops: 0,
        profitStroops: -10,
      },
    ]);
    const xlm = await service.getLeaderboard(50, "xlm");
    expect(xlm).toHaveLength(1);
    expect(xlm[0]).toMatchObject({ player: "GA", wageredStroops: 100, profitStroops: -100 });
  });

  it("splits stats into xlm and usdc buckets", async () => {
    const stats = await makeService().getStats();
    expect(stats.tokens).toEqual({
      xlm: { settledInSample: 1, volumeStroops: 100, paidOutStroops: 0 },
      usdc: { settledInSample: 2, volumeStroops: 50, paidOutStroops: 80 },
    });
    expect(stats.volumeStroops).toBe(150);
    expect(stats.paidOutStroops).toBe(80);
  });
});
