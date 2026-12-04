export function receiptCode(number: number) {
  return 'REC-' + String(number).padStart(3, '0')
}

const ecAmount = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' })
const ecQuantity = new Intl.NumberFormat('es-EC', { maximumFractionDigits: 2 })

export function usd(amount: string | number | null) {
  return amount === null ? '—' : ecAmount.format(Number(amount))
}

export function units(amount: string | number) {
  return ecQuantity.format(Number(amount))
}

export function decimalInput(value: string) {
  return value.trim().replace(',', '.')
}

export function cents(value: string) {
  const normalized = decimalInput(value)
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(normalized)) return null
  const [whole, frac = ''] = normalized.split('.')
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'))
}

