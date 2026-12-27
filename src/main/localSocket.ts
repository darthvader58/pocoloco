import { request, type ClientRequest, type IncomingMessage } from 'node:http';

/** Whether this is a file or a pipe on this computer. On Windows, `\\server\pipe` would lead to another one. */
export const isLocalSocket = (path: string): boolean => /^\/(?!\/)/.test(path) || /^(\/\/\.\/pipe\/|\\\\\.\\pipe\\)[^/\\]+$/.test(path);

/** Asks a program on this computer. This is the only place in Poco that opens a connection, and it cannot leave the computer. */
export function askSocket(socketPath: string, path: string, answered: (answer: IncomingMessage) => void): ClientRequest {
  if (!isLocalSocket(socketPath)) throw new Error(`${socketPath || 'Nothing'} is not on this computer`);
  const question = request({ socketPath, path, headers: { host: 'localhost' }, agent: false }, answered);
  question.end();
  return question;
}
