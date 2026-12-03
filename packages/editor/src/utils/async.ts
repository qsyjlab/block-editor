/**
 * Debounce function
 */
export function debounce<T extends (...args: any[]) => any>(
  func: T,
  wait: number,
): (...args: Parameters<T>) => void {
  let timeout: any

  return function (this: any, ...args: Parameters<T>) {
    clearTimeout(timeout)
    timeout = setTimeout(() => func.apply(this, args), wait)
  }
}

/**
 * Throttle function
 */
export function throttle<T extends (...args: any[]) => any>(
  func: T,
  limit: number,
): (...args: Parameters<T>) => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastArgs: Parameters<T> | null = null
  let lastThis: any = null

  return function (this: any, ...args: Parameters<T>) {
    lastArgs = args
    lastThis = this
    if (timer !== null) return

    func.apply(this, args)
    lastArgs = null
    timer = setTimeout(() => {
      timer = null
      if (!lastArgs) return
      const nextArgs = lastArgs
      const nextThis = lastThis
      lastArgs = null
      lastThis = null
      func.apply(nextThis, nextArgs)
    }, limit)
  }
}
