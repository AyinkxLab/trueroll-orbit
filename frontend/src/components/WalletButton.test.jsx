import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import WalletButton from "./WalletButton";

vi.mock("@stellar/freighter-api", () => ({
  isConnected: vi.fn(async () => true),
  requestAccess: vi.fn(
    async () => "GABC2345678901234567890123456789012345678901234567890ABCDEFG",
  ),
  getPublicKey: vi.fn(
    async () => "GABC2345678901234567890123456789012345678901234567890ABCDEFG",
  ),
  getNetworkDetails: vi.fn(async () => ({
    network: "TESTNET",
    networkPassphrase: "Test SDF Network ; September 2015",
  })),
}));

const ADDRESS = "GABC2345678901234567890123456789012345678901234567890ABCDEFG";

describe("WalletButton", () => {
  it("connects through Freighter and reports the address", async () => {
    const onConnect = vi.fn();
    render(<WalletButton address={null} onConnect={onConnect} />);

    await userEvent.click(screen.getByRole("button", { name: /connect freighter/i }));

    expect(onConnect).toHaveBeenCalledWith(ADDRESS);
  });

  it("connects even when the wallet's selected network is Mainnet", async () => {
    const freighter = await import("@stellar/freighter-api");
    freighter.getNetworkDetails.mockResolvedValueOnce({
      network: "PUBLIC",
      networkPassphrase: "Public Global Stellar Network ; September 2015",
    });
    const onConnect = vi.fn();
    render(<WalletButton address={null} onConnect={onConnect} />);

    await userEvent.click(screen.getByRole("button", { name: /connect freighter/i }));

    expect(onConnect).toHaveBeenCalledWith(ADDRESS);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the connected address once a wallet is attached", () => {
    render(<WalletButton address={ADDRESS} onConnect={vi.fn()} />);

    expect(screen.getByText("GABC…DEFG")).toBeInTheDocument();
  });

  it("offers an install link when no wallet is present", async () => {
    const freighter = await import("@stellar/freighter-api");
    freighter.isConnected.mockResolvedValueOnce(false);

    render(<WalletButton address={null} onConnect={vi.fn()} />);

    expect(
      await screen.findByRole("link", { name: /install freighter/i }),
    ).toHaveAttribute("href", "https://www.freighter.app/");
  });
});
