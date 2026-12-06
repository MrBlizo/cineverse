export const REGIONS = [
  ["CH", "Switzerland"],
  ["MA", "Morocco"],
  ["FR", "France"],
  ["DE", "Germany"],
  ["GB", "United Kingdom"],
  ["US", "United States"],
  ["ES", "Spain"],
  ["IT", "Italy"],
] as const;

export const regionName = (code: string) => REGIONS.find(([c]) => c === code)?.[1] ?? code;
