import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, View } from 'react-native';

type Props = {
  variant?: 'list' | 'form' | 'dashboard';
  rows?: number;
  /** No outer padding: for use inside a card or an already padded area. */
  flat?: boolean;
};

const WIDTHS = ['70%', '50%', '62%', '80%', '45%'] as const;
const times = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Placeholder shown until data arrives. Button spinners stay as ActivityIndicator. */
export default function Skeleton({ variant = 'list', rows = 6, flat }: Props) {
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    let live = true;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.45, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
      ]),
    );
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then(reduce => {
        if (live && !reduce) loop.start();
      });
    return () => {
      live = false;
      loop.stop();
    };
  }, [pulse]);

  return (
    <Animated.View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      style={[s.root, !flat && s.padded, { opacity: pulse }]}
    >
      {variant === 'dashboard' && (
        <>
          <View style={s.tiles}>
            {times(4).map(i => (
              <View key={i} style={[s.box, s.tile]}>
                <View style={[s.bar, s.thin, { width: '60%' }]} />
                <View style={[s.bar, s.big, { width: '40%' }]} />
              </View>
            ))}
          </View>
          <View style={s.box}>
            <View style={[s.bar, s.chart]} />
          </View>
        </>
      )}
      {times(rows).map(i =>
        variant === 'form' ? (
          <View key={i} style={s.field}>
            <View style={[s.bar, s.thin, { width: '30%' }]} />
            <View style={[s.bar, s.input]} />
          </View>
        ) : (
          <View key={i} style={[s.box, s.row]}>
            <View style={[s.bar, s.avatar]} />
            <View style={s.lines}>
              <View style={[s.bar, s.line, { width: WIDTHS[i % WIDTHS.length] }]} />
              <View style={[s.bar, s.thin, { width: WIDTHS[(i + 1) % WIDTHS.length] }]} />
            </View>
          </View>
        ),
      )}
    </Animated.View>
  );
}

// Translucent greys so it works on light and dark backgrounds.
const s = StyleSheet.create({
  root: { alignSelf: 'stretch', flexGrow: 1, flexShrink: 1, overflow: 'hidden', gap: 12 },
  padded: { padding: 16 },
  box: { borderWidth: 2, borderColor: 'rgba(128,128,128,0.35)', borderRadius: 8, padding: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  lines: { flex: 1, gap: 8 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: { flexGrow: 1, flexBasis: '45%', gap: 10 },
  field: { gap: 8 },
  bar: { backgroundColor: 'rgba(128,128,128,0.28)', borderRadius: 4 },
  thin: { height: 10 },
  line: { height: 14 },
  big: { height: 24 },
  avatar: { width: 40, height: 40, borderRadius: 8 },
  input: { height: 44, borderRadius: 8 },
  chart: { height: 140 },
});
