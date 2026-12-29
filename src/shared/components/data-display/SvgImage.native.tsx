import React from 'react';
import { ImageStyle, StyleProp, StyleSheet } from 'react-native';
import { SvgXml } from 'react-native-svg';

export const SvgImage = ({ svg, style }: { svg: string; style: StyleProp<ImageStyle> }) => {
  const { width, height } = StyleSheet.flatten(style) as { width?: number; height?: number };
  return <SvgXml xml={svg} width={width} height={height} />;
};
