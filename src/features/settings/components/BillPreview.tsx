import React, { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ReceiptPaperFormat } from '../../pos/components/ReceiptPrintPreviewModal';

/** White border around the sheet: the printed margin is not part of the page itself */
const MARGIN = 10;

/** Width of the sheet on the screen, in CSS pixels */
const PAPER_WIDTH: Record<ReceiptPaperFormat, number> = { '80mm': 302, '140x210mm': 530, halfA4Landscape: 794 };

export interface BillPreviewProps {
  html: string;
  paperFormat: ReceiptPaperFormat;
}

/** The bill exactly as it is printed, made as wide as there is room. */
export const BillPreview = ({ html, paperFormat }: BillPreviewProps) => {
  const frame = useRef<any>(null);
  const [room, setRoom] = useState(0);
  const [height, setHeight] = useState(700);
  const width = PAPER_WIDTH[paperFormat];
  const scale = room > 0 ? Math.min(1, (room - 2 * MARGIN) / width) : 1;

  const measure = () => {
    const body = frame.current?.contentDocument?.body;
    if (body) setHeight(body.scrollHeight + 8);
  };

  return (
    <View style={styles.room} onLayout={(e) => setRoom(e.nativeEvent.layout.width)}>
      <View style={[styles.sheet, { width: width * scale + 2 * MARGIN, height: height * scale + 2 * MARGIN }]}>
        {React.createElement('iframe', {
          ref: frame,
          title: 'Bill preview',
          srcDoc: html,
          onLoad: measure,
          scrolling: 'no',
          style: { border: 0, width, height, flexShrink: 0, transform: `scale(${scale})`, transformOrigin: '0 0', background: '#fff', display: 'block' },
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  room: { width: '100%', alignItems: 'center' },
  sheet: { overflow: 'hidden', padding: MARGIN - 1, borderRadius: 4, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#CBD5E1' },
});
