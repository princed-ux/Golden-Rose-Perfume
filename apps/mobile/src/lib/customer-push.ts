export const supportsCustomerPush = false;

export const enableCustomerPush: (viewer: string) => Promise<void> = async () => {
  throw new Error('Device push is available on signed Android and iOS builds.');
};
export const detachCustomerPush: (viewer: string) => Promise<void> = async () => {};
export const useCustomerPush: (viewer: string | null, ready: boolean) => void = () => {};
