/**
 * Event bus port contract.
 * Provides fire-and-forget publish and reactive subscribe semantics.
 * Implementations may be in-process (EventEmitter), Convex-backed, or external (Redis, etc.).
 */
export interface IEventBus {
  /**
   * Publishes an event to the given topic.
   * Delivery guarantees depend on the implementation (at-most-once for in-process,
   * at-least-once for persisted buses).
   * @param topic - The event topic (e.g., "workflow.completed", "node.failed")
   * @param payload - Arbitrary JSON-serialisable data attached to the event
   */
  publish(topic: string, payload: Record<string, any>): Promise<void>;

  /**
   * Subscribes a handler to events on the given topic.
   * @param topic - The topic to subscribe to
   * @param handler - Callback invoked with the event payload on each published event
   * @returns An unsubscribe function — call it to remove the handler
   */
  subscribe(topic: string, handler: (payload: Record<string, any>) => void): () => void;
}
