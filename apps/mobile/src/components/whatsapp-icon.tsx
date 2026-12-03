
import { Image } from 'expo-image';
import whatsAppLogo from '../../assets/brand/whatsapp.png';

type WhatsAppIconProps = {
  size?: number;

  /*
   * Accepted for compatibility with existing
   * icon call sites. The brand image itself
   * retains its original colors.
   */
  color?: string;
  strokeWidth?: number;
};

export function WhatsAppIcon({
  size = 24,
}: WhatsAppIconProps) {
  return (
    <Image
      alt=""
      source={whatsAppLogo}

      style={{
        width: size,
        height: size,
      }}

      contentFit="contain"
      accessible={false}
    />
  );
}

export default WhatsAppIcon;
