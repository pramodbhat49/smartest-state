// India's 28 states and 8 union territories.
// Each gets its own colour and a short code. Colours people already link to a state are kept
// (Karnataka red and yellow, Tamil Nadu yellow, Delhi blue, Jammu and Kashmir white); the rest are
// picked to be as far apart as possible, readable on the dark theme, and avoid saffron. No flags or map outlines (see the design doc, Risks).
// sq is the coloured-square emoji used in the share line, since states have no flag emoji.

export interface StateInfo {
  code: string;
  name: string;
  ut: boolean;
  color: string;
  color2?: string; // second colour for a two-colour badge (Karnataka: red and yellow)
  sq: string;
}

export const STATES: StateInfo[] = [
  { code: "AP", name: "Andhra Pradesh", ut: false, color: "#E69999", sq: "🟥" },
  { code: "AR", name: "Arunachal Pradesh", ut: false, color: "#C91DA6", sq: "🟪" },
  { code: "AS", name: "Assam", ut: false, color: "#3EAA09", sq: "🟩" },
  { code: "BR", name: "Bihar", ut: false, color: "#EFCF8F", sq: "🟨" },
  { code: "CG", name: "Chhattisgarh", ut: false, color: "#818F24", sq: "🟨" },
  { code: "GA", name: "Goa", ut: false, color: "#00A6A6", sq: "🟦" },
  { code: "GJ", name: "Gujarat", ut: false, color: "#7E98CE", sq: "🟦" },
  { code: "HR", name: "Haryana", ut: false, color: "#25F425", sq: "🟩" },
  { code: "HP", name: "Himachal Pradesh", ut: false, color: "#55F6F6", sq: "🟦" },
  { code: "JH", name: "Jharkhand", ut: false, color: "#816131", sq: "🟫" },
  { code: "KA", name: "Karnataka", ut: false, color: "#D62839", color2: "#FFD23F", sq: "🟥" },
  { code: "KL", name: "Kerala", ut: false, color: "#2FA05A", sq: "🟩" },
  { code: "MP", name: "Madhya Pradesh", ut: false, color: "#96F655", sq: "🟩" },
  { code: "MH", name: "Maharashtra", ut: false, color: "#A63F62", sq: "🟥" },
  { code: "MN", name: "Manipur", ut: false, color: "#8525F4", sq: "🟪" },
  { code: "ML", name: "Meghalaya", ut: false, color: "#A3DCB6", sq: "🟩" },
  { code: "MZ", name: "Mizoram", ut: false, color: "#DCA3D0", sq: "🟪" },
  { code: "NL", name: "Nagaland", ut: false, color: "#DA500B", sq: "🟫" },
  { code: "OD", name: "Odisha", ut: false, color: "#A64D3F", sq: "🟫" },
  { code: "PB", name: "Punjab", ut: false, color: "#D8F425", sq: "🟨" },
  { code: "RJ", name: "Rajasthan", ut: false, color: "#FF5DA2", sq: "🟪" },
  { code: "SK", name: "Sikkim", ut: false, color: "#318161", sq: "🟩" },
  { code: "TN", name: "Tamil Nadu", ut: false, color: "#F7C600", sq: "🟨" },
  { code: "TG", name: "Telangana", ut: false, color: "#DC8FEF", sq: "🟪" },
  { code: "TR", name: "Tripura", ut: false, color: "#F425F4", sq: "🟪" },
  { code: "UP", name: "Uttar Pradesh", ut: false, color: "#8F8FEF", sq: "🟦" },
  { code: "UK", name: "Uttarakhand", ut: false, color: "#25F485", sq: "🟩" },
  { code: "WB", name: "West Bengal", ut: false, color: "#7B2FBE", sq: "🟪" },
  { code: "AN", name: "Andaman and Nicobar Islands", ut: true, color: "#316C81", sq: "🟦" },
  { code: "CH", name: "Chandigarh", ut: true, color: "#CBF986", sq: "🟩" },
  { code: "DH", name: "Dadra and Nagar Haveli and Daman and Diu", ut: true, color: "#AA7409", sq: "🟫" },
  { code: "DL", name: "Delhi", ut: true, color: "#1F6FEB", sq: "🟦" },
  { code: "JK", name: "Jammu and Kashmir", ut: true, color: "#F4F4F4", sq: "⬜" },
  { code: "LA", name: "Ladakh", ut: true, color: "#86DAF9", sq: "🟦" },
  { code: "LD", name: "Lakshadweep", ut: true, color: "#25F4CA", sq: "🟦" },
  { code: "PY", name: "Puducherry", ut: true, color: "#F68B55", sq: "🟧" },
];

export const STATE_BY_CODE: Record<string, StateInfo> = Object.fromEntries(
  STATES.map((s) => [s.code, s]),
);

export function isState(code: unknown): code is string {
  return typeof code === "string" && code in STATE_BY_CODE;
}
