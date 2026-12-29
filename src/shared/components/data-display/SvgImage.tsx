import React from 'react';
import { Image, ImageStyle, StyleProp } from 'react-native';

/** Shows an SVG text. Web version; phones use SvgImage.native.tsx, because <Image> cannot show an SVG there. */
export const SvgImage = ({ svg, style }: { svg: string; style: StyleProp<ImageStyle> }) => (
  // Not "utf8,": react-native-web would encode such a URI a second time
  <Image
    source={{ uri: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` }}
    style={style}
    resizeMode="contain"
  />
);
