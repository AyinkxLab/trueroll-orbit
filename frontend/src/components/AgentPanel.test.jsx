import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import AgentPanel from "./AgentPanel";

const info = {
  enabled: true,
  price: "$0.01",
  network: "stellar:testnet",
  tokenContractId: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  rounds: [],
};

const round = {
  roundId: "11111111-1111-1111-1111-111111111111",
  player: "GABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  guess: 4,
  wager: 10_000_000,
  status: "ticket_issued",
  createdAt: Date.now() - 5000,
};

const mockFetch = (rounds = [round]) =>
  vi.fn(async (url) => {
    if (String(url).endsWith("/api/agent/info")) {
      return { ok: true, json: async () => info };
    }
    if (String(url).endsWith("/api/agent/rounds")) {
      return { ok: true, json: async () => ({ rounds }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  });

describe("AgentPanel", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows price, network, command and recent rounds", async () => {
    vi.stubGlobal("fetch", mockFetch());
    render(<AgentPanel apiUrl="https://api.test" pollMs={60_000} />);
    expect(screen.getByText(/API_URL=https:\/\/api\.test/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/\$0\.01/)).toBeInTheDocument());
    expect(screen.getByText("stellar:testnet")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("GUESS 4")).toBeInTheDocument());
    expect(screen.getByText("1 XLM")).toBeInTheDocument();
    expect(screen.getByText(/ticket_issued/i)).toBeInTheDocument();
  });

  it("polls rounds again after the interval", async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal("fetch", fetchMock);
    render(<AgentPanel apiUrl="https://api.test" pollMs={20} />);
    await waitFor(() => {
      const roundCalls = fetchMock.mock.calls.filter(([url]) =>
        String(url).endsWith("/api/agent/rounds"),
      );
      expect(roundCalls.length).toBeGreaterThanOrEqual(2);
    });
  });

  it("shows an empty state and hides API errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    render(<AgentPanel apiUrl="https://api.test" pollMs={60_000} />);
    await waitFor(() =>
      expect(screen.getByText("Agent API unavailable")).toBeInTheDocument(),
    );
    expect(screen.getByText("No agent rounds yet.")).toBeInTheDocument();
  });

  it("never renders secret fields even if the API leaks them", async () => {
    vi.stubGlobal(
      "fetch",
      mockFetch([{ ...round, secret: "deadbeef".repeat(8), playerSecret: "cafebabe" }]),
    );
    const { container } = render(
      <AgentPanel apiUrl="https://api.test" pollMs={60_000} />,
    );
    await waitFor(() => expect(screen.getByText("GUESS 4")).toBeInTheDocument());
    expect(container.textContent).not.toContain("deadbeef");
    expect(container.textContent).not.toContain("cafebabe");
    expect(container.textContent).not.toContain("playerSecret");
  });
});
