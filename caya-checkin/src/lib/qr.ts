import QRCode from 'qrcode'

/**
 * QR codes are used for one thing only: sharing the address of the hosted app so
 * it can be installed on another device. They are drawn here by the bundled
 * qrcode package, never by an image service, because sending the address to a
 * third party would be a network request and this app does not make any.
 */
export async function linkQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    width: 240,
    margin: 1,
    color: { dark: '#14211C', light: '#FFFFFF' },
  })
}
