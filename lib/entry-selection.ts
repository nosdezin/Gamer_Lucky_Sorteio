export function toggleSelectedNumber(selected: number[], number: number) {
  return selected.includes(number)
    ? selected.filter((item) => item !== number)
    : [...selected, number].sort((a, b) => a - b);
}

export function calculateEntryTotal(priceCents: number, selectedNumbers: number[]) {
  return priceCents * selectedNumbers.length;
}
