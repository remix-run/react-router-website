export function isHost(expectedHost: string, request: Request) {
  let host = request.headers.get("Host");
  if (!host) {
    try {
      host = new URL(request.url).host;
    } catch {
      return false;
    }
  }

  return expectedHost === host;
}
