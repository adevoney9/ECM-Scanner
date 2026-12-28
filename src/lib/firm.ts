/** Letterhead and default signatory for reports. Edit here to change what prints at the top and bottom of every letter. */
export const FIRM = {
  name: "AC Sunshine Securities LLC",
  logo: "/ac-sunshine-logo.png",
  addressLine: "200 E. Robinson Street, STE 295, Orlando, FL 32801",
  email: "ycui@acsunshine.com",
  phone: "917-593-8838",
  signatory: "Anthony DeVoney",
  signatoryTitle: "VP of Investment Banking",
  /** Always printed in the trading-profile section (polished from the firm's own wording). */
  tradingApproach:
    "Capturing liquidity without sending a negative signal to the market calls for a surgical, algorithmic approach. AC Sunshine Securities operates an API trading system that can reach multiple dark pools and participate algorithmically in trading volume, which keeps our footprint light and reduces the impact of our sales on the market.",
} as const;

/** The people a letter can be sent by. `signature` = a typed script signature is printed above the name. */
export const SIGNERS: { name: string; title: string; signature: boolean; email?: string }[] = [
  { name: "Anthony DeVoney", title: "VP of Investment Banking", signature: true, email: "anthony.devoney@acsunshine.com" },
  { name: "Mingchen Song", title: "Investment Banker", signature: true, email: "acsib@acsunshine.com" },
];

/** The signer's own email, printed under their title, if we have one. */
export function signerEmail(name: string): string | null {
  return SIGNERS.find((x) => x.name.toLowerCase() === name.trim().toLowerCase())?.email ?? null;
}

/** The script signature to print above this name, if that person has one. */
export function signatureFor(name: string): string | null {
  const s = SIGNERS.find((x) => x.name.toLowerCase() === name.trim().toLowerCase());
  return s?.signature ? s.name : null;
}

/** Fonts for the typed signature: the on-screen stack and the single face used in Word (ships with Office on Windows and Mac). */
export const SIGNATURE_FONT_CSS = '"Brush Script MT", "Segoe Script", "Snell Roundhand", cursive';
export const SIGNATURE_FONT_WORD = "Brush Script MT";
