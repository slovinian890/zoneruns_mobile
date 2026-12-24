/** Shows a page from map-page.ts and keeps it up to date. */
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { StyleSheet } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { AuroraColors } from '@/constants/theme';

export interface MapPageHandle {
  /** For things that happen once. What the map should keep showing belongs in `state`. */
  send: (message: MapMessage) => void;
}

export type MapMessage = { type: string } & Record<string, unknown>;

interface MapPageViewProps {
  html: string;
  /** What the map shows. Each message goes out when it's a new object, and all of them again whenever the page has loaded. */
  state: (MapMessage | null)[];
  /** The page has loaded, also after it crashed and came back. Called after `state` was sent. */
  onReady?: () => void;
  onEvent: (event: MapMessage) => void;
  ref?: Ref<MapPageHandle>;
}

export function MapPageView({ html, state, onReady, onEvent, ref }: MapPageViewProps) {
  const webView = useRef<WebView>(null);
  const isReady = useRef(false);
  const sent = useRef(new Map<string, MapMessage>());

  // Phones can stop the page while the app is in the background, which leaves
  // an empty map. A new key puts a fresh one in its place.
  const [pageKey, setPageKey] = useState(0);
  const replacePage = () => {
    isReady.current = false;
    setPageKey((key) => key + 1);
  };

  const send = useCallback((message: MapMessage) => {
    if (isReady.current) webView.current?.postMessage(JSON.stringify(message));
  }, []);
  useImperativeHandle(ref, () => ({ send }), [send]);

  const sendState = () => {
    for (const message of state) {
      if (!message || sent.current.get(message.type) === message) continue;
      sent.current.set(message.type, message);
      send(message);
    }
  };
  useEffect(() => {
    if (isReady.current) sendState();
  });

  const onMessage = ({ nativeEvent }: WebViewMessageEvent) => {
    let event: MapMessage;
    try {
      event = JSON.parse(nativeEvent.data);
    } catch {
      return;
    }
    if (event.type === 'ready') {
      isReady.current = true;
      sent.current.clear();
      sendState();
      onReady?.();
    } else {
      onEvent(event);
    }
  };

  return (
    <WebView
      key={pageKey}
      ref={webView}
      source={{ html }}
      style={styles.page}
      originWhitelist={['*']}
      javaScriptEnabled
      domStorageEnabled
      cacheEnabled
      scrollEnabled={false}
      bounces={false}
      overScrollMode="never"
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      onMessage={onMessage}
      onContentProcessDidTerminate={replacePage}
      onRenderProcessGone={replacePage}
      // Links in the map's credits must not open inside the map.
      onShouldStartLoadWithRequest={({ url }) => url.startsWith('about:') || url.startsWith('data:')}
    />
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: AuroraColors.mapGround },
});
