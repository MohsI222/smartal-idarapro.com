import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { getApiUrlPrefix } from '@/lib/api';

interface ServerEventOptions {
  onInsert?: (payload: any) => void;
  onUpdate?: (payload: any) => void;
  onDelete?: (payload: any) => void;
  table?: string;
  enabled?: boolean;
  skipWhenHidden?: boolean; // Don't fire callbacks when tab is hidden
}

export function useServerEvents({
  onInsert,
  onUpdate,
  onDelete,
  table,
  enabled = true,
  skipWhenHidden = true
}: ServerEventOptions) {
  const { token } = useAuth();
  const eventSourceRef = useRef<EventSource | null>(null);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const [reconnecting, setReconnecting] = useState(false);

  useEffect(() => {
    if (!enabled || !token) return;

    const connect = () => {
      // Connect to SSE endpoint with token as query parameter
      // EventSource doesn't support custom headers, so we use query param
      const apiPrefix = getApiUrlPrefix();
      const eventSource = new EventSource(`${apiPrefix}/events?token=${encodeURIComponent(token)}`);

      eventSourceRef.current = eventSource;

      eventSource.onopen = () => {
        console.log('[SSE] Connection opened');
        setReconnecting(false);
        reconnectAttemptsRef.current = 0; // Reset reconnect attempts on successful connection
      };

      eventSource.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          console.log('[SSE] Received event:', data);

          // Skip connection events (type: 'connected') that don't have a table
          if (data.type === 'connected' || !data.table) {
            console.log('[SSE] Skipping connection/event without table');
            return;
          }

          // Filter by table if specified
          if (table && data.table !== table) {
            console.log(`[SSE] Skipping event - table mismatch: data.table=${data.table}, expected=${table}`);
            return;
          }

          // Skip callbacks when tab is hidden to reduce server load
          if (skipWhenHidden && document.visibilityState === 'hidden') {
            console.log('[SSE] Skipping event - tab is hidden');
            return;
          }

          console.log(`[SSE] Processing event: ${data.event} for table: ${data.table}`);
          switch (data.event) {
            case 'INSERT':
              onInsert?.(data);
              break;
            case 'UPDATE':
              onUpdate?.(data);
              break;
            case 'DELETE':
              onDelete?.(data);
              break;
          }
        } catch (error) {
          console.error('[SSE] Error parsing event:', error);
        }
      };

      eventSource.onerror = (error) => {
        console.error('[SSE] Connection error:', error);
        eventSource.close();

        // Exponential backoff: 1s, 2s, 4s, 8s, max 30s
        const attempts = reconnectAttemptsRef.current;
        const backoffMs = Math.min(1000 * Math.pow(2, attempts), 30000);

        console.log(`[SSE] Reconnecting in ${backoffMs}ms (attempt ${attempts + 1})`);
        setReconnecting(true);

        reconnectTimeoutRef.current = setTimeout(() => {
          reconnectAttemptsRef.current++;
          connect();
        }, backoffMs);
      };
    };

    connect();

    return () => {
      console.log('[SSE] Cleaning up connection');
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };
  }, [token, table, enabled, skipWhenHidden]); // Remove onInsert/onUpdate/onDelete from deps to prevent reconnection loops

  return {
    connected: eventSourceRef.current?.readyState === EventSource.OPEN,
    reconnecting
  };
}
