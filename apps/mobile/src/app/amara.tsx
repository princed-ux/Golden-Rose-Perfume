import { HOME_PATH } from '../lib/shopping-routes';
import { Redirect } from 'expo-router';

export default function AmaraRedirect() {
  return <Redirect href={{ pathname: HOME_PATH, params: { assistant: 'open' } }} />;
}
