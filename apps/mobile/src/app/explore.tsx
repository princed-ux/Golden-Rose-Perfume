import { SHOP_PATH } from '../lib/shopping-routes';
import { Redirect } from 'expo-router';

export default function ExploreRedirect() {
  return <Redirect href={SHOP_PATH} />;
}
