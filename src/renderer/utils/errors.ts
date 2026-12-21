/** Errors from the main process arrive wrapped: "Error invoking remote method '…': Error: <the message>". */
export function describeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}
