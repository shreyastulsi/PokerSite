import { memo } from 'react';
import { Image } from 'expo-image';
import { View } from 'react-native';
import { finishFor, seating } from '@/lib/tableIllustration';
import { themeName } from '@/theme';

const art = {
  walnut: require('../../assets/images/resort/walnut.webp'),
  sapphire: require('../../assets/images/resort/sapphire.webp'),
  summit: require('../../assets/images/resort/summit.webp'),
  ivory: require('../../assets/images/resort/ivory.webp'),
  navy: require('../../assets/images/resort/navy.webp'),
  pine: require('../../assets/images/resort/pine.webp'),
  ruby: require('../../assets/images/resort/ruby.webp'),
  cream: require('../../assets/images/resort/cream.webp'),
  amber: require('../../assets/images/resort/amber.webp'),
  charcoal: require('../../assets/images/resort/charcoal.webp'),
  copper: require('../../assets/images/resort/copper.webp'),
  sky: require('../../assets/images/resort/sky.webp'),
  hunter: require('../../assets/images/resort/hunter.webp'),
  indigo: require('../../assets/images/resort/indigo.webp'),
  pearl: require('../../assets/images/resort/pearl.webp'),
  far: require('../../assets/images/resort/far.webp'),
  near: require('../../assets/images/resort/near.webp'),
  side: require('../../assets/images/resort/side.webp'),
};

export const lakeBackdrop =
  themeName === 'light'
    ? require('../../assets/images/resort/ice.webp')
    : require('../../assets/images/cove-night.webp');

const covers = {
  welcome: require('../../assets/images/resort/signature.webp'),
  clubs: require('../../assets/images/resort/cinema.webp'),
  entry: require('../../assets/images/resort/painting.webp'),
};

export function ResortCover({ scene }: { scene: keyof typeof covers }) {
  return (
    <Image
      accessible={false}
      source={covers[scene]}
      contentFit="cover"
      contentPosition="top center"
      style={{ width: '100%', aspectRatio: 2.24, maxHeight: 196, borderRadius: 18, marginBottom: 16 }}
    />
  );
}

type Props = { id: string; seats: number; occupied: number; bigBlind: number; width: number };

// The camera moves the whole scene as a unit. Only a change to the public
// summary can replace a chair, and there is no rendering loop or game feed.
export const IllustratedTable = memo(function IllustratedTable({
  id,
  seats,
  occupied,
  bigBlind,
  width: w,
}: Props) {
  const finish = finishFor(bigBlind);
  const chairs = seating(id, seats, occupied);
  const fullRing = seats === 9;
  const shadow = themeName === 'dark' ? 'rgba(0,10,20,.52)' : 'rgba(7,42,57,.31)';
  const table = { width: w * 0.72, height: w * 0.31, left: w * 0.14 };
  function row(which: 'far' | 'side' | 'near') {
    return chairs
      .filter((c) => c.row === which)
      .map(({ x, art: key, mirror, filled }) => {
        const h =
          which === 'far'
            ? (filled ? 0.395 : 0.32) * (fullRing ? 0.84 : 1)
            : which === 'side'
              ? filled
                ? 0.396
                : 0.31
              : (filled ? 0.318 : 0.213) * (fullRing ? 0.76 : 1);
        const width = w * h * (which === 'side' ? 0.79 : which === 'near' && !filled ? 1.05 : 0.775);
        const bottom =
          which === 'far'
            ? fullRing
              ? 0.385
              : 0.409
            : which === 'side'
              ? 0.494
              : fullRing && Math.abs(x - 0.5) > 0.2
                ? 0.574
                : 0.632;
        return (
          <Image
            key={which + x}
            source={art[key]}
            contentFit="fill"
            transition={0}
            style={{
              position: 'absolute',
              left: w * x - width / 2,
              top: w * (bottom - h),
              width,
              height: w * h,
              transform: [{ scaleX: mirror ? -1 : 1 }],
            }}
          />
        );
      });
  }
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: w, height: w * 0.66 }}
    >
      <View
        style={{
          position: 'absolute',
          left: w * 0.09,
          top: w * 0.367,
          width: w * 0.82,
          height: w * 0.21,
          borderRadius: w,
          backgroundColor: shadow,
          boxShadow: `0 2px ${w * 0.055}px ${shadow}`,
        }}
      />
      <Image
        source={art[finish]}
        contentFit="fill"
        style={{
          position: 'absolute',
          ...table,
          height: w * 0.106,
          top: w * 0.495,
          opacity: 0.11,
          transform: [{ scaleY: -1 }],
        }}
      />
      {row('far')}
      {row('side')}
      <Image source={art[finish]} contentFit="fill" style={{ position: 'absolute', ...table, top: w * 0.221 }} />
      {row('near')}
    </View>
  );
});
