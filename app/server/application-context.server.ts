import { createContext, type RouterContextProvider } from 'react-router';
import type { Application } from './application.server';

/** React Router context slot holding the request's {@link Application}. Set once in workers/app.ts. */
export const applicationContext = createContext<Application>();

/** The request's application, for loaders and actions. */
export function applicationOf(context: Readonly<RouterContextProvider>): Application {
  return context.get(applicationContext);
}
