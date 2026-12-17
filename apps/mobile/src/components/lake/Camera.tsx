import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, PanResponder, Platform, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { Image } from 'expo-image';
import { useStore } from '@/lib/store';
import { Txt } from '@/components/ui';
import { colors, themeName } from '@/theme';

export function useTravel() {
  const motion = useStore((s) => s.motion);
  const [reduce, setReduce] = useState(true);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduce).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => sub.remove();
  }, []);
  return !reduce && motion !== 'off';
}

function framing(detail: number, x: number, y: number, width: number, height: number) {
  const zoom = [1, 1.52, 2.22][detail];
  const offset = (target: number) => Math.min((zoom - 1) / 2, Math.max((1 - zoom) / 2, (.5 - target) * zoom));
  const tx = width * offset(x) * (y > .6 ? 0 : .64);
  const ty = height * (detail === 1 && y > .6 ? .065 : offset(y) * .61);
  return { zoom, tx, ty };
}

// The tip of the painted dock is 70.5% of the way down both backgrounds.
// Project it through the same camera as the terrain before drawing the paths.
export function projectDock(x: number, y: number, width: number, height: number) {
  const { zoom, tx, ty } = framing(1, x, y, width, height);
  return { dx: tx, fromBottom: height * (.5 - .205 * zoom) - ty };
}

// The two paintings share coordinates. Camera and pins use the same theme-independent world.
export function Terrain({ detail, x = .5, y = .5, animate }: { detail: number; x?: number; y?: number; animate: boolean }) {
  const [size, resize] = useState({ width: 0, height: 0 });
  const { zoom, tx, ty } = framing(detail, x, y, size.width, size.height);
  const [camera] = useState(() => ({
    scale: new Animated.Value(zoom), left: new Animated.Value(tx), top: new Animated.Value(ty),
  }));
  useEffect(() => {
    const options = { duration: animate ? 230 : 0, useNativeDriver: Platform.OS !== 'web' };
    const animation = Animated.parallel([
      Animated.timing(camera.scale, { ...options, toValue: zoom }),
      Animated.timing(camera.left, { ...options, toValue: tx }),
      Animated.timing(camera.top, { ...options, toValue: ty }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [animate, camera, zoom, tx, ty]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={(e) => resize(e.nativeEvent.layout)}>
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [
        { translateX: camera.left }, { translateY: camera.top }, { scale: camera.scale },
      ] }]}>
        <View style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
          <Image source={require('../../../assets/images/lake.webp')} contentFit="fill" style={{ position: 'absolute', width: '200%', height: '100%', left: themeName === 'dark' ? '-100%' : 0 }} />
        </View>
      </Animated.View>
    </View>
  );
}

function distance(event: GestureResponderEvent) {
  const [a,b] = event.nativeEvent.touches;
  return a && b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0;
}

// Snap to meaningful distances. Pinch and swipe are shortcuts for the same
// actions as the accessible controls. Leave vertical scrolling to the roster.
export function Travel({ children, step, farther }: {
  children: ReactNode; step: (by: number) => void; farther: () => void;
}) {
  const [gestures] = useState(() => {
    let start = 0, delta = 0;
    let actions = { farther, step };
    const responder = PanResponder.create({
      onMoveShouldSetPanResponderCapture: (e,g) => distance(e) > 0 || (Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy)*1.5),
      onPanResponderGrant: (event) => { start = distance(event); delta = 0; },
      onPanResponderMove: (event) => {
        const d = distance(event);
        if (d && start) delta = d - start;
      },
      onPanResponderRelease: (_,g) => {
        if (start) {
          if (delta < -22) actions.farther();
        } else if (Math.abs(g.dx) > 42) actions.step(g.dx < 0 ? 1 : -1);
      },
      onPanResponderTerminationRequest: () => false,
    });
    return { ...responder, update: (next: typeof actions) => { actions = next; } };
  });
  // A lobby refresh may land while two fingers are still on the glass.
  useLayoutEffect(() => gestures.update({ farther, step }), [farther, step, gestures]);
  return (
    <View style={{ flex: 1 }} {...gestures.panHandlers}>
      {children}
    </View>
  );
}

// Overview camera. Move the painting and its landmarks as one layer so the
// location pressed is always the location under the finger.
function createMapCamera() {
  const camera = {
    scale: new Animated.Value(1), x: new Animated.Value(0), y: new Animated.Value(0),
    zoom: 1, left: 0, top: 0, width: 0, height: 0,
    start: 0, oldZoom: 1, oldLeft: 0, oldTop: 0,
  };
  function move(zoom: number, x: number, y: number) {
    const bound = (value: number, extent: number) => {
      const edge = extent * (zoom - 1) / 2;
      return Math.max(-edge, Math.min(edge, value));
    };
    camera.zoom = zoom;
    camera.left = bound(x, camera.width);
    camera.top = bound(y, camera.height);
    camera.scale.setValue(zoom);
    camera.x.setValue(camera.left);
    camera.y.setValue(camera.top);
  }
  const responder = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (e,g) => distance(e) > 0 || (camera.zoom > 1 && Math.hypot(g.dx,g.dy) > 6),
    onPanResponderGrant: (e) => {
      camera.start = distance(e);
      camera.oldZoom = camera.zoom;
      camera.oldLeft = camera.left;
      camera.oldTop = camera.top;
    },
    onPanResponderMove: (e,g) => {
      const d = distance(e);
      const zoom = camera.start && d ? Math.max(1, Math.min(2.5, camera.oldZoom * d / camera.start)) : camera.zoom;
      move(zoom, camera.oldLeft + g.dx, camera.oldTop + g.dy);
    },
  });
  return {
    ...responder.panHandlers,
    scale: camera.scale, x: camera.x, y: camera.y,
    layout: (w: number, h: number) => { camera.width = w; camera.height = h; move(1,0,0); },
    zoomBy: (step: number) => move(Math.max(1, Math.min(2.5, camera.zoom + step)), camera.left, camera.top),
  };
}

export function MapViewport({ children }: { children: ReactNode }) {
  const [{ scale, x, y, layout, zoomBy, ...handlers }] = useState(createMapCamera);
  return (
    <View style={{ flex: 1, overflow: 'hidden' }} {...handlers}
      onLayout={(e) => layout(e.nativeEvent.layout.width, e.nativeEvent.layout.height)}>
      <Animated.View style={{ flex: 1, transform: [{translateX: x}, {translateY: y}, {scale}] }}>
        {children}
      </Animated.View>
      <View style={{ position: 'absolute', bottom: '18%', left: 12 }}>
        {[1,-1].map((sign) => <Pressable key={sign} accessibilityRole="button" accessibilityLabel={sign > 0 ? 'Zoom in' : 'Zoom out'}
          style={{ width: 40, height: 40, borderRadius: 15, backgroundColor: colors.surface, marginTop: 4, justifyContent: 'center' }}
          onPress={() => zoomBy(sign * .5)}>
          <Txt center variant="h2">{sign > 0 ? '+' : '−'}</Txt>
        </Pressable>)}
      </View>
    </View>
  );
}
