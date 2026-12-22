import { fireEvent, render, screen } from "@testing-library/react";
import CryptoContext from "./CryptoContext";
import App from "./App";

jest.mock("./pages/StocksDesk", () => ({ __esModule: true, default: () => "the desk" })); // it would scan 500 stocks

test("renders app header, and one button swaps between the crypto site and the money desk", async () => {
  render(
    <CryptoContext>
      <App />
    </CryptoContext>
  );
  expect(screen.getByLabelText(/CryptoXplorers home/i)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("link", { name: "Switch to MoneyXplorers" }));
  expect(await screen.findByText("the desk")).toBeInTheDocument();
  expect(screen.getByLabelText("MoneyXplorers home")).toBeInTheDocument();
  expect(screen.queryByLabelText("Display currency")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("link", { name: "Switch to CryptoXplorers" }));
  expect(screen.getByLabelText("CryptoXplorers home")).toBeInTheDocument();
});
