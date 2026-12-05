/** A rough 0–4 score for the strength meter: length first, then variety. Not a security control; the server enforces the minimum. */
export function passwordStrength(password: string): 0 | 1 | 2 | 3 | 4 {
  if (password.length < 10) return password ? 1 : 0
  const variety = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length
  const repetitive = /^(.)\1+$/.test(password) || new Set(password).size < 5
  if (repetitive) return 1
  const score = 1 + (password.length >= 14 ? 1 : 0) + (variety >= 3 ? 1 : 0) + (password.length >= 18 || variety === 4 ? 1 : 0)
  return Math.min(4, score) as 1 | 2 | 3 | 4
}
