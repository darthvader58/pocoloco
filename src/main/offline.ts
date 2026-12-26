import type { Session } from 'electron';

/** Poco only ever loads files that came with the app. */
export function isAllowedUrl(url: string): boolean {
  return url.startsWith('file:///') || url.startsWith('devtools://');
}

/** Blocks every request that is not for one of the app's own files, and counts the attempts. */
export function goOffline(session: Session): { blocked(): number } {
  let blocked = 0;
  session.webRequest.onBeforeRequest((details, callback) => {
    const cancel = !isAllowedUrl(details.url);
    if (cancel) blocked++;
    callback({ cancel });
  });
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  return { blocked: () => blocked };
}
