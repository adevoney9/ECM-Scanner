/** Letterhead and default signatory for reports. Edit here to change what prints at the top and bottom of every letter. */
export const FIRM = {
  name: "AC Sunshine Securities LLC",
  logo: "/ac-sunshine-logo.png",
  addressLine: "200 E. Robinson Street, STE 295, Orlando, FL 32801",
  email: "ycui@acsunshine.com",
  phone: "917-593-8838",
  signatory: "Ying Cui",
  signatoryTitle: "President and CEO",
  /** Always printed in the trading-profile section (polished from the firm's own wording). */
  tradingApproach:
    "Capturing liquidity without sending a negative signal to the market calls for a surgical, algorithmic approach. AC Sunshine Securities operates an API trading system that can reach multiple dark pools and participate algorithmically in trading volume, which keeps our footprint light and reduces the impact of our sales on the market.",
} as const;
