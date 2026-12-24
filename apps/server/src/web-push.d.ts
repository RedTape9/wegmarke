declare module 'web-push' {
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
  export function sendNotification(subscription: unknown, payload: string, options: { TTL: number; vapidDetails: { subject: string; publicKey: string; privateKey: string } }): Promise<unknown>;
}
