import { useEffect, useRef, useState } from 'react';

import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useRouter } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useQueryClient } from '@tanstack/react-query';

import {
  ArrowLeft,
  MapPin,
  Plus,
  Pencil,
  Trash2,
  CheckCircle2,
  Phone,
} from 'lucide-react-native';

import {
  Screen,
  Button,
  Loading,
  EmptyState,
  useUI,
} from '../components/commerce';

import { useCustomerSession } from '../lib/customer-auth';

import {
  cleanDeliveryText,
  customerDeliveryKey,
  DeliveryConflictError,
  loadCustomerDelivery,
  MAX_ADDRESS_LABEL,
  MAX_ADDRESS_LENGTH,
  MAX_SAVED_ADDRESSES,
  normalizeAddress,
  saveCustomerDelivery,
  useCustomerDelivery,
  validDeliveryPhone,
  type DeliveryAddress,
  type DeliveryProfile,
} from '../lib/customer-delivery';

import {
  colors,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

/* =====================================================
   GOLDEN ROSE — CUSTOMER DELIVERY DETAILS
===================================================== */

type EditorProps = {
  viewer: string;
  initial: DeliveryProfile;
};

function DeliveryEditor({
  viewer,
  initial,
}: EditorProps) {
  const ui = useUI();
  const palette = usePalette();
  const styles = useThemedStyles(baseStyles);
  const cache = useQueryClient();

  const [saved, setSaved] = useState(initial);

  const [draft, setDraft] = useState(initial);

  const [editing, setEditing] =
    useState<DeliveryAddress | null>(null);

  const [confirmRemove, setConfirmRemove] =
    useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const request =
    useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      request.current?.abort();
    };
  }, []);

  const changed =
    JSON.stringify(saved) !== JSON.stringify(draft);

  function clearFeedback() {
    setError('');
    setNotice('');
  }

  /* ===================================================
     ADDRESS CREATION AND EDITING
  =================================================== */

  function addAddress() {
    if (
      busy ||
      editing ||
      draft.addresses.length >= MAX_SAVED_ADDRESSES
    ) {
      return;
    }

    clearFeedback();

    setConfirmRemove(null);

    setEditing({
      id: randomUUID(),
      label: '',
      details: '',
    });
  }

  function editAddress(address: DeliveryAddress) {
    if (busy || editing) return;

    clearFeedback();

    setConfirmRemove(null);

    setEditing({
      ...address,
    });
  }

  function finishAddress() {
    if (!editing || busy) return;

    clearFeedback();

    try {
      const address =
        normalizeAddress(editing);

      setDraft(current => {
        const existing =
          current.addresses.some(
            item => item.id === address.id,
          );

        if (
          !existing &&
          current.addresses.length >= MAX_SAVED_ADDRESSES
        ) {
          return current;
        }

        const addresses =
          existing
            ? current.addresses.map(item =>
                item.id === address.id
                  ? address
                  : item,
              )
            : [
                ...current.addresses,
                address,
              ];

        return {
          ...current,
          addresses,
          defaultAddressId:
            current.defaultAddressId ?? address.id,
        };
      });

      setEditing(null);

      setNotice(
        'Address updated. Select Save changes to store it in your account.',
      );
    } catch (issue) {
      setError(
        issue instanceof Error
          ? issue.message
          : 'Check your delivery address.',
      );
    }
  }

  /* ===================================================
     DEFAULT ADDRESS AND REMOVAL
  =================================================== */

  function chooseDefault(id: string) {
    if (busy) return;

    clearFeedback();

    setDraft(current => {
      if (
        !current.addresses.some(
          address => address.id === id,
        )
      ) {
        return current;
      }

      return {
        ...current,
        defaultAddressId: id,
      };
    });
  }

  function removeAddress(id: string) {
    if (busy || editing) return;

    if (confirmRemove !== id) {
      setConfirmRemove(id);
      return;
    }

    clearFeedback();

    setDraft(current => {
      const addresses =
        current.addresses.filter(
          address => address.id !== id,
        );

      return {
        ...current,

        addresses,

        defaultAddressId:
          current.defaultAddressId === id
            ? addresses[0]?.id ?? null
            : current.defaultAddressId,
      };
    });

    setConfirmRemove(null);
  }

  /* ===================================================
     SAVE COMPLETE DELIVERY PROFILE
  =================================================== */

  async function saveProfile() {
    if (
      request.current ||
      editing ||
      !changed ||
      conflict
    ) {
      return;
    }

    clearFeedback();

    if (!validDeliveryPhone(draft.phone)) {
      setError('Enter a valid phone number.');
      return;
    }

    const controller = new AbortController();

    request.current = controller;

    setBusy(true);

    try {
      const result =
        await saveCustomerDelivery(
          viewer,

          {
            ...draft,
            phone: draft.phone.trim(),
          },

          controller.signal,
        );

      if (controller.signal.aborted) return;

      cache.setQueryData(
        customerDeliveryKey(viewer),
        result,
      );

      setSaved(result);
      setDraft(result);

      setNotice(
        'Your delivery details have been saved.',
      );
    } catch (issue) {
      if (controller.signal.aborted) return;

      if (issue instanceof DeliveryConflictError) {
        setConflict(true);
      }

      setError(
        issue instanceof Error
          ? issue.message
          : 'Unable to save delivery details.',
      );
    } finally {
      request.current = null;

      if (!controller.signal.aborted) {
        setBusy(false);
      }
    }
  }

  /* ===================================================
     RECOVER FROM MULTI-DEVICE EDIT CONFLICTS
  =================================================== */

  async function reloadProfile() {
    if (request.current) return;

    clearFeedback();

    const controller = new AbortController();

    request.current = controller;

    setBusy(true);

    try {
      const result =
        await loadCustomerDelivery(
          viewer,
          controller.signal,
        );

      if (controller.signal.aborted) return;

      cache.setQueryData(
        customerDeliveryKey(viewer),
        result,
      );

      setDraft(result);
      setSaved(result);
      setEditing(null);
      setConfirmRemove(null);
      setConflict(false);

      setNotice(
        'Your latest saved information has been restored.',
      );
    } catch (issue) {
      if (controller.signal.aborted) return;

      setError(
        issue instanceof Error
          ? issue.message
          : 'Unable to reload your details.',
      );
    } finally {
      request.current = null;

      if (!controller.signal.aborted) {
        setBusy(false);
      }
    }
  }

  function discardChanges() {
    if (busy) return;

    setDraft(saved);
    setEditing(null);
    setConfirmRemove(null);

    clearFeedback();
  }

  /* ===================================================
     DELIVERY PROFILE INTERFACE
  =================================================== */

  return (
    <>
      <View style={ui.panel}>
        <View style={ui.row}>
          <Phone
            size={23}
            color={palette.goldDark}
          />

          <Text style={ui.sectionTitle}>
            Contact number
          </Text>
        </View>

        <Text style={ui.muted}>
          Save the phone number Golden Rose
          should use when contacting you
          about your orders.
        </Text>

        <TextInput
          style={ui.input}
          value={draft.phone}
          onChangeText={phone =>
            setDraft(current => ({
              ...current,
              phone,
            }))
          }
          editable={!busy}
          keyboardType="phone-pad"
          autoComplete="tel"
          accessibilityLabel="Saved contact number"
          maxLength={30}
          placeholder="Enter your phone number"
          placeholderTextColor={palette.muted}
        />

        <Text style={ui.small}>
          This contact number does not change
          your authentication credentials.
        </Text>
      </View>

      <View style={ui.panel}>
        <View style={ui.row}>
          <MapPin
            size={23}
            color={palette.goldDark}
          />

          <Text style={ui.sectionTitle}>
            Saved addresses
          </Text>
        </View>

        <Text style={ui.muted}>
          Your preferred address will be
          filled in automatically when you
          prepare an order.
        </Text>

        <Text style={ui.small}>
          {draft.addresses.length}
          {' of '}
          {MAX_SAVED_ADDRESSES}
          {' addresses saved'}
        </Text>

        {draft.addresses.length === 0 ? (
          <View style={styles.emptyAddress}>
            <MapPin
              size={30}
              color={palette.goldDark}
            />

            <Text style={styles.addressLabel}>
              No saved addresses
            </Text>

            <Text style={styles.emptyDescription}>
              Add your home, office or another
              preferred delivery location.
            </Text>
          </View>
        ) : null}

        {draft.addresses.map(address => {
          const preferred =
            address.id === draft.defaultAddressId;

          return (
            <View
              key={address.id}
              style={[
                styles.addressCard,

                preferred && {
                  borderColor: palette.goldDark,
                },
              ]}
            >
              <View style={styles.addressHeader}>
                <MapPin
                  size={21}
                  color={palette.goldDark}
                />

                <View style={styles.addressIdentity}>
                  <Text style={styles.addressLabel}>
                    {address.label}
                  </Text>

                  {preferred ? (
                    <View style={styles.defaultRow}>
                      <CheckCircle2
                        size={15}
                        color={palette.success}
                      />

                      <Text style={styles.defaultText}>
                        Preferred address
                      </Text>
                    </View>
                  ) : null}
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    `Edit ${address.label}`
                  }
                  disabled={busy || editing !== null}
                  onPress={() =>
                    editAddress(address)
                  }
                  style={styles.iconButton}
                >
                  <Pencil
                    size={19}
                    color={palette.goldDark}
                  />
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    `Remove ${address.label}`
                  }
                  disabled={busy || editing !== null}
                  onPress={() =>
                    removeAddress(address.id)
                  }
                  style={styles.iconButton}
                >
                  <Trash2
                    size={19}
                    color={palette.danger}
                  />
                </Pressable>
              </View>

              <Text style={styles.addressDetails}>
                {address.details}
              </Text>

              {!preferred ? (
                <Button
                  secondary
                  disabled={busy}
                  onPress={() =>
                    chooseDefault(address.id)
                  }
                >
                  Set as preferred
                </Button>
              ) : null}

              {confirmRemove === address.id ? (
                <View style={styles.confirmation}>
                  <Text style={ui.error}>
                    Remove this saved address?
                  </Text>

                  <Button
                    secondary
                    disabled={busy}
                    onPress={() =>
                      removeAddress(address.id)
                    }
                  >
                    Confirm removal
                  </Button>

                  <Button
                    secondary
                    onPress={() =>
                      setConfirmRemove(null)
                    }
                  >
                    Cancel
                  </Button>
                </View>
              ) : null}
            </View>
          );
        })}

        {!editing &&
        draft.addresses.length < MAX_SAVED_ADDRESSES ? (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={addAddress}
            style={styles.addButton}
          >
            <Plus
              size={20}
              color={palette.goldDark}
            />

            <Text style={styles.addButtonText}>
              Add delivery address
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* ADDRESS EDITOR */}

      {editing ? (
        <View style={ui.panel}>
          <Text style={ui.sectionTitle}>
            {draft.addresses.some(
              address => address.id === editing.id,
            )
              ? 'Edit delivery address'
              : 'New delivery address'}
          </Text>

          <Text style={styles.fieldLabel}>
            Address label
          </Text>

          <TextInput
            style={ui.input}
            value={editing.label}
            onChangeText={label =>
              setEditing(current =>
                current
                  ? {
                      ...current,
                      label,
                    }
                  : null,
              )
            }
            editable={!busy}
            maxLength={MAX_ADDRESS_LABEL}
            accessibilityLabel="Address label"
            placeholder="Home, office or another location"
            placeholderTextColor={palette.muted}
          />

          <Text style={styles.fieldLabel}>
            Delivery address and instructions
          </Text>

          <TextInput
            style={[
              ui.input,
              styles.addressInput,
            ]}
            value={editing.details}
            onChangeText={details =>
              setEditing(current =>
                current
                  ? {
                      ...current,
                      details,
                    }
                  : null,
              )
            }
            editable={!busy}
            multiline
            textAlignVertical="top"
            maxLength={MAX_ADDRESS_LENGTH}
            accessibilityLabel="Delivery address"
            placeholder="Street address, area, city and delivery instructions"
            placeholderTextColor={palette.muted}
          />

          <Text style={ui.small}>
            {cleanDeliveryText(editing.details).length}
            {' / '}
            {MAX_ADDRESS_LENGTH}
            {' characters'}
          </Text>

          <Button
            disabled={busy}
            onPress={finishAddress}
          >
            Apply address
          </Button>

          <Button
            secondary
            disabled={busy}
            onPress={() => {
              setEditing(null);
              clearFeedback();
            }}
          >
            Cancel
          </Button>
        </View>
      ) : null}

      {/* SAVE FEEDBACK */}

      {error ? (
        <Text
          accessibilityLiveRegion="polite"
          style={ui.error}
        >
          {error}
        </Text>
      ) : null}

      {notice ? (
        <View
          accessibilityLiveRegion="polite"
          style={styles.notice}
        >
          <CheckCircle2
            size={20}
            color={palette.success}
          />

          <Text style={styles.noticeText}>
            {notice}
          </Text>
        </View>
      ) : null}

      {conflict ? (
        <Button
          secondary
          disabled={busy}
          onPress={() => {
            void reloadProfile();
          }}
        >
          Reload latest saved details
        </Button>
      ) : null}

      <Button
        disabled={
          busy ||
          !changed ||
          editing !== null ||
          conflict
        }
        onPress={() => {
          void saveProfile();
        }}
      >
        {busy
          ? 'Saving...'
          : changed
            ? 'Save changes'
            : 'All changes saved'}
      </Button>

      {changed || editing ? (
        <Button
          secondary
          disabled={busy}
          onPress={discardChanges}
        >
          Discard unsaved changes
        </Button>
      ) : null}

      <Text style={ui.small}>
        Saved information is private to your
        customer account. Your selected delivery
        details will be shared with Golden Rose
        when you submit an order request.
      </Text>
    </>
  );
}

/* =====================================================
   ACCOUNT-SCOPED SCREEN
===================================================== */

export default function DeliveryDetailsScreen() {
  const router = useRouter();
  const customer = useCustomerSession();

  const palette = usePalette();
  const ui = useUI();
  const styles = useThemedStyles(baseStyles);

  const viewer =
    customer.user?.id ?? null;

  const profile =
    useCustomerDelivery(
      viewer,
      customer.ready,
    );

  function goBack() {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/account');
    }
  }

  return (
    <Screen
      title="Delivery details"
      subtitle="Make your next order easier"
    >
      <Pressable
        accessibilityRole="button"
        onPress={goBack}
        style={styles.backButton}
      >
        <ArrowLeft
          size={20}
          color={palette.goldDark}
        />

        <Text style={styles.addButtonText}>
          Back to account
        </Text>
      </Pressable>

      {!customer.ready ? (
        <Loading />
      ) : !viewer ? (
        <View style={ui.panel}>
          <Text style={ui.sectionTitle}>
            Sign in to save delivery details
          </Text>

          <Text style={ui.muted}>
            Your addresses are stored securely
            against your own account.
          </Text>

          <Button
            onPress={() =>
              router.push({
                pathname: '/auth',
                params: {
                  returnTo: '/account',
                },
              })
            }
          >
            Sign in
          </Button>
        </View>
      ) : profile.isPending ? (
        <Loading />
      ) : !profile.data ? (
        <EmptyState
          title="Delivery details unavailable"
          description={
            profile.error instanceof Error
              ? profile.error.message
              : 'Unable to retrieve your saved addresses.'
          }
          action="Try again"
          onPress={() => {
            void profile.refetch();
          }}
        />
      ) : (
        <DeliveryEditor
          key={viewer}
          viewer={viewer}
          initial={profile.data}
        />
      )}
    </Screen>
  );
}

/* =====================================================
   RESPONSIVE THEMED STYLES
===================================================== */

const baseStyles = StyleSheet.create({
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    gap: 9,
  },

  addressCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: 13,
    backgroundColor: colors.surface,
    gap: 12,
  },

  addressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  addressIdentity: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },

  addressLabel: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },

  addressDetails: {
    color: colors.secondary,
    fontSize: 14,
    lineHeight: 23,
  },

  defaultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
  },

  defaultText: {
    color: colors.success,
    fontSize: 11,
    fontWeight: '600',
  },

  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  addButton: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    minHeight: 50,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 14,
  },

  addButtonText: {
    color: colors.goldDark,
    fontSize: 14,
    fontWeight: '600',
  },

  fieldLabel: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },

  addressInput: {
    minHeight: 115,
  },

  confirmation: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 12,
    gap: 10,
  },

  emptyAddress: {
    padding: 20,
    alignItems: 'center',
    backgroundColor: colors.cream,
    borderRadius: 14,
    gap: 10,
  },

  emptyDescription: {
    color: colors.secondary,
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
  },

  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 12,
    backgroundColor: colors.cream,
    padding: 14,
  },

  noticeText: {
    flex: 1,
    color: colors.success,
    fontSize: 13,
    lineHeight: 21,
  },
});