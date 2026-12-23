import { useEffect } from "react";
import { useApplicationTestMode } from "@/stores/testMode";
import { checkoutModeCurrent, type GameCheckout } from "./data";

type Review = Pick<GameCheckout, "applicationId" | "catalog" | "testMode" | "testModeGeneration">;

export function useCheckoutTestMode(checkout: Review | undefined, close: () => void): void {
  const generation = useApplicationTestMode((state) => state.authorizationGeneration);
  useEffect(() => {
    if (checkout && !checkoutModeCurrent(checkout)) close();
  }, [generation, checkout, close]);
}
