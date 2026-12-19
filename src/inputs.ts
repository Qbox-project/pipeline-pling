function parseCommaSeparatedList(
  input: string,
  lowercase: boolean,
): string[] {
  const entries = input
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  return lowercase
    ? entries.map((entry) => entry.toLowerCase())
    : entries;
}

export function parseBranchList(input: string): string[] {
  return parseCommaSeparatedList(input, false);
}

export function parseUsernameList(input: string): string[] {
  return parseCommaSeparatedList(input, true);
}

export function parseActionList(input: string): string[] {
  return parseCommaSeparatedList(input, true);
}

export function parseLabelList(input: string, { matchLiteral = false } = {}): string[] {
  const value = input.trim();
  if (value.startsWith('[')) {
    let labels: unknown;
    try {
      labels = JSON.parse(value);
    } catch {
      // Keep ordinary labels like [bug] compatible. Fail closed if a
      // string array was started but is malformed.
      if (/^\[\s*["\]]/.test(value)) {
        throw new Error('Invalid JSON label list. Expected an array of label names.');
      }
    }
    if (labels !== undefined) {
      if (!Array.isArray(labels) || !labels.every((label) => typeof label === 'string')) {
        throw new Error('A JSON label list must contain only strings.');
      }
      return labels.map((label) => label.trim().toLowerCase()).filter(Boolean);
    }
  }

  // Redact even if a single comma-bearing label was supplied as plain text.
  const labels = parseCommaSeparatedList(value, true);
  if (matchLiteral && value.includes(',')) labels.push(value.toLowerCase());
  return labels;
}
