import type { RequestHandler } from 'msw'

/**
 * The endpoints the story set exercises.
 *
 * Every story here renders a panel from explicit props rather than the app's run
 * loader, so none of them fetches. The list stays empty on purpose: a catch-all
 * handler would make a future story that accidentally reaches the network look
 * like it has data, which is exactly the failure MSW is here to prevent.
 */
export const mswHandlers: RequestHandler[] = []
