// A tiny in-process fan-out for alerts. The Alert module publishes one event
// per support donation; every connected browser source (OBS) is a subscriber.

export type AlertEvent = {
  id: string;
  type: "donation" | "test";
  title: string;
  donatorName: string;
  message: string | null;
  amountText: string | null;
  amountMinor: number | null;
  currency: string | null;
  channel: string | null;
  occurredAt: string | null;
  receivedAt: string;
  // Present only when TTS is enabled for the alert.
  ttsText?: string;
  ttsUrl?: string;
};

export type AlertSubscriber = (event: AlertEvent) => void;

export type Broadcaster = {
  subscribe(subscriber: AlertSubscriber): () => void;
  publish(event: AlertEvent): void;
  subscriberCount(): number;
  history(): AlertEvent[];
};

export function createBroadcaster(options: { historyLimit?: number } = {}): Broadcaster {
  const subscribers = new Set<AlertSubscriber>();
  const history: AlertEvent[] = [];
  const historyLimit = options.historyLimit ?? 20;

  return {
    subscribe(subscriber) {
      subscribers.add(subscriber);
      return () => {
        subscribers.delete(subscriber);
      };
    },
    publish(event) {
      history.push(event);
      while (history.length > historyLimit) history.shift();
      for (const subscriber of subscribers) {
        try {
          subscriber(event);
        } catch {
          // A broken subscriber (for example a socket that just closed) must
          // never stop the other browser sources from receiving the alert.
        }
      }
    },
    subscriberCount: () => subscribers.size,
    history: () => history.slice(),
  };
}
