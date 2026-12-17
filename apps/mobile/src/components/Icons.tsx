import { View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type IconName = 'play' | 'social' | 'wallet' | 'me' | 'plus' | 'search' | 'filter' | 'back' | 'menu' | 'chat' | 'smile' | 'eye' | 'go' | 'cards' | 'group' | 'moon' | 'sun' | 'grid';

/** Small line icons, drawn here so the app needs no icon font. */
export function Icon(props: { name: IconName; size?: number; color: string; strokeWidth?: number }) {
  const size = props.size ?? 24;
  const stroke = { stroke: props.color, strokeWidth: props.strokeWidth ?? 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  // In a box of its own, so it sits above a button's painted face like the words beside it do.
  return (
    <View style={{ width: size, height: size }}>
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {props.name === 'grid' ? (
        <>
          <Rect x="3" y="3" width="7" height="7" rx="1.5" {...stroke} />
          <Rect x="14" y="3" width="7" height="7" rx="1.5" {...stroke} />
          <Rect x="3" y="14" width="7" height="7" rx="1.5" {...stroke} />
          <Rect x="14" y="14" width="7" height="7" rx="1.5" {...stroke} />
        </>
      ) : null}
      {props.name === 'play' ? (
        <Path d="M12 3 C12 3 4.5 9.5 4.5 14 C4.5 16.6 6.5 18.3 8.8 18.3 C10 18.3 11 17.8 11.6 17 C11.4 18.7 10.7 20 9.4 21 L14.6 21 C13.3 20 12.6 18.7 12.4 17 C13 17.8 14 18.3 15.2 18.3 C17.5 18.3 19.5 16.6 19.5 14 C19.5 9.5 12 3 12 3 Z" {...stroke} />
      ) : null}
      {props.name === 'social' ? (
        <>
          <Circle cx="9" cy="8.5" r="3.2" {...stroke} />
          <Path d="M2.8 19.5 C3.3 16 5.8 14.2 9 14.2 C12.2 14.2 14.7 16 15.2 19.5" {...stroke} />
          <Path d="M15.5 5.6 C17.1 5.8 18.3 7.1 18.3 8.7 C18.3 10.3 17.1 11.6 15.5 11.8" {...stroke} />
          <Path d="M17.6 14.6 C19.6 15.2 20.9 16.9 21.2 19.5" {...stroke} />
        </>
      ) : null}
      {props.name === 'wallet' ? (
        <>
          <Rect x="3" y="6" width="18" height="13" rx="3" {...stroke} />
          <Path d="M3 10 L21 10" {...stroke} />
          <Circle cx="16.5" cy="14.5" r="1" fill={props.color} />
        </>
      ) : null}
      {props.name === 'me' ? (
        <>
          <Circle cx="12" cy="8.5" r="3.6" {...stroke} />
          <Path d="M4.8 20 C5.4 16.2 8.3 14.4 12 14.4 C15.7 14.4 18.6 16.2 19.2 20" {...stroke} />
        </>
      ) : null}
      {props.name === 'eye' ? (
        <>
          <Path d="M2.5 12 C5 7.5 8.3 5.5 12 5.5 C15.7 5.5 19 7.5 21.5 12 C19 16.5 15.7 18.5 12 18.5 C8.3 18.5 5 16.5 2.5 12 Z" {...stroke} />
          <Circle cx="12" cy="12" r="2.8" {...stroke} />
        </>
      ) : null}
      {props.name === 'moon' ? <Path d="M20 14.2 C18.9 14.7 17.7 15 16.4 15 C11.8 15 8.2 11.3 8.2 6.8 C8.2 5.6 8.4 4.5 8.9 3.5 C5.5 4.8 3.2 8 3.2 11.8 C3.2 16.7 7.2 20.7 12.1 20.7 C15.7 20.7 18.8 18.5 20 14.2 Z" {...stroke} /> : null}
      {props.name === 'sun' ? (
        <>
          <Circle cx="12" cy="12" r="4" {...stroke} />
          <Path d="M12 2.5 L12 4.5 M12 19.5 L12 21.5 M2.5 12 L4.5 12 M19.5 12 L21.5 12 M5.3 5.3 L6.7 6.7 M17.3 17.3 L18.7 18.7 M5.3 18.7 L6.7 17.3 M17.3 6.7 L18.7 5.3" {...stroke} />
        </>
      ) : null}
      {props.name === 'go' ? <Path d="M5 12 L19 12 M13 6 L19 12 L13 18" {...stroke} /> : null}
      {props.name === 'cards' ? (
        <>
          <Rect x="4" y="6" width="10" height="14" rx="2" {...stroke} />
          <Path d="M9 4.5 L17.5 3.5 C18.6 3.4 19.5 4.1 19.6 5.2 L20.6 14.5 C20.7 15.6 20 16.5 18.9 16.6 L17 16.8" {...stroke} />
        </>
      ) : null}
      {props.name === 'group' ? (
        <>
          <Circle cx="12" cy="8" r="3.2" {...stroke} />
          <Path d="M5.5 19.5 C5.5 16 8.4 14 12 14 C15.6 14 18.5 16 18.5 19.5" {...stroke} />
          <Path d="M4.5 12.5 C3.3 12 2.5 10.9 2.5 9.6 C2.5 8.3 3.3 7.2 4.5 6.8 M19.5 12.5 C20.7 12 21.5 10.9 21.5 9.6 C21.5 8.3 20.7 7.2 19.5 6.8" {...stroke} />
        </>
      ) : null}
      {props.name === 'plus' ? <Path d="M12 5 L12 19 M5 12 L19 12" {...stroke} /> : null}
      {props.name === 'search' ? (
        <>
          <Circle cx="11" cy="11" r="6" {...stroke} />
          <Path d="M15.6 15.6 L20 20" {...stroke} />
        </>
      ) : null}
      {props.name === 'filter' ? <Path d="M4 7 L20 7 M7 12 L17 12 M10 17 L14 17" {...stroke} /> : null}
      {props.name === 'back' ? <Path d="M14.5 5 L7.5 12 L14.5 19" {...stroke} /> : null}
      {props.name === 'menu' ? <Path d="M5 7 L19 7 M5 12 L19 12 M5 17 L19 17" {...stroke} /> : null}
      {props.name === 'chat' ? (
        <Path d="M5 5.5 H19 C20.1 5.5 21 6.4 21 7.5 V14.5 C21 15.6 20.1 16.5 19 16.5 H11 L6.5 20 V16.5 H5 C3.9 16.5 3 15.6 3 14.5 V7.5 C3 6.4 3.9 5.5 5 5.5 Z" {...stroke} />
      ) : null}
      {props.name === 'smile' ? (
        <>
          <Circle cx="12" cy="12" r="8.5" {...stroke} />
          <Path d="M8.3 13.8 C9.2 15.6 10.5 16.4 12 16.4 C13.5 16.4 14.8 15.6 15.7 13.8" {...stroke} />
          <Circle cx="9" cy="10" r="1.1" fill={props.color} />
          <Circle cx="15" cy="10" r="1.1" fill={props.color} />
        </>
      ) : null}
    </Svg>
    </View>
  );
}
