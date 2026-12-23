export const euroCountries = ["AD", "AT", "BE", "BG", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MC", "ME", "MT", "NL", "PT", "SI", "SK", "SM", "VA", "XK"];

export function giftCardPin(input: string): string {
  return input.replaceAll(/[\s-]/g, "").toUpperCase();
}

export function giftCardBody(code: string, postalCode: string, country: string, isEuro: boolean) {
  return { pin: giftCardPin(code), postal_code: isEuro ? undefined : postalCode.trim(), country_code: isEuro ? country : undefined };
}
