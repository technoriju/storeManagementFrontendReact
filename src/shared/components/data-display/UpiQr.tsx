import React from 'react';
import { Image, ImageStyle, StyleProp } from 'react-native';
import QRCode from 'qrcode';
import { SvgImage } from './SvgImage';
import { QR_CODE_DATA_URI } from '../../../assets/qrCodeAsset';

/** UPI ID inside the merchant QR picture of the shop (assets/qrCodeAsset) */
const PICTURE_UPI_ID = '8617633023@okbizaxis';

interface UpiPayee {
  upiId?: string;
  businessName: string;
}

const isPicture = (payee: UpiPayee) => payee.upiId?.trim().toLowerCase() === PICTURE_UPI_ID;

const upiQrSvg = ({ upiId = '', businessName }: UpiPayee): string => {
  const { modules } = QRCode.create(
    `upi://pay?pa=${upiId.trim()}&pn=${encodeURIComponent(businessName)}&cu=INR`,
    { errorCorrectionLevel: 'M' },
  );
  let path = '';
  for (let y = 0; y < modules.size; y++) {
    for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) path += `M${x} ${y}h1v1h-1z`;
  }
  const side = modules.size + 4;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 ${side} ${side}" shape-rendering="crispEdges"><rect x="-2" y="-2" width="${side}" height="${side}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
};

/** Image source of the "scan to pay" code. It always pays to the UPI ID of the Business Profile. */
export const upiQrUri = (payee: UpiPayee): string =>
  isPicture(payee) ? QR_CODE_DATA_URI : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(upiQrSvg(payee))}`;

export const UpiQr = ({ payee, style }: { payee: UpiPayee; style: StyleProp<ImageStyle> }) =>
  isPicture(payee) ? (
    <Image source={{ uri: QR_CODE_DATA_URI }} style={style} resizeMode="contain" />
  ) : (
    <SvgImage svg={upiQrSvg(payee)} style={style} />
  );
