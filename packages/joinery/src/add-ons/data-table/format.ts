import type { CellFormat } from './catalog.ts'

export interface FormatOptions {
  /** A BCP 47 locale. Default: the browser locale. */
  locale?: string
  /** An ISO 4217 code. Default: USD. */
  currency?: string
}

type Value = string | number | boolean | null | undefined

/** A number from a number, or from a string that is a number. Otherwise `null`. */
function numberOf(value: Value): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string' || value.trim() === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function formatDate(value: Value, locale: string | undefined): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  // UTC: an ISO date with no time is midnight UTC, and must keep its day.
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(date)
}

/** The options of `Intl` for a format of numbers, or `null` for a format of text. */
function numberStyle(format: CellFormat, currency: string): Intl.NumberFormatOptions | null {
  if (format === 'number') return {}
  if (format === 'percent') return { style: 'percent' }
  return format === 'currency' ? { style: 'currency', currency } : null
}

function formatted(value: Value, format: CellFormat, options: FormatOptions): string | null {
  if (format === 'date') return formatDate(value, options.locale)
  const number = numberOf(value)
  const style = numberStyle(format, options.currency ?? 'USD')
  if (number === null || style === null) return null
  return new Intl.NumberFormat(options.locale, style).format(number)
}

/**
 * The text of a cell. A value that the format cannot show, and a locale or a currency that
 * `Intl` refuses, give the value as plain text.
 */
export function formatCell(
  value: Value,
  format: CellFormat = 'text',
  options: FormatOptions = {},
): string {
  if (value === null || value === undefined) return ''
  try {
    return formatted(value, format, options) ?? String(value)
  } catch {
    return String(value)
  }
}
