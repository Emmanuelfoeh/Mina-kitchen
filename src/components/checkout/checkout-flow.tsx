'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useCartStore } from '@/stores/cart-store';
import { useUserStore } from '@/stores/user-store';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DeliverySelection } from './delivery-selection';
import { AddressForm } from './address-form';
import { OrderScheduling } from './order-scheduling';
import { OrderSummary } from './order-summary';
import {
  CheckCircle,
  Truck,
  Calendar,
  CreditCard,
  AlertCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { calculateTax, calculateDeliveryFee } from '@/utils';
import type { Address } from '@/types';
import { useCurrency } from '@/hooks/use-currency';

type CheckoutStep = 'delivery' | 'address' | 'scheduling' | 'summary';

interface CheckoutData {
  deliveryType: 'delivery' | 'pickup';
  deliveryAddress?: Address;
  scheduledFor?: Date;
  specialInstructions?: string;
}

export function CheckoutFlow() {
  const { format } = useCurrency();
  const router = useRouter();
  const {
    items,
    hasItems,
    isSyncing,
    syncError,
    isAuthenticated: cartIsAuthenticated,
    syncCart,
  } = useCartStore();
  const { isAuthenticated } = useUserStore();

  const [currentStep, setCurrentStep] = useState<CheckoutStep>('delivery');
  const [checkoutData, setCheckoutData] = useState<CheckoutData>({
    deliveryType: 'delivery',
  });
  const [isInitializing, setIsInitializing] = useState(true);
  // One visit, one order: every attempt carries this key, and the next visit
  // makes a new one. Not randomUUID, which plain-http addresses do not have.
  const [checkoutKey] = useState(() =>
    Array.from(crypto.getRandomValues(new Uint8Array(16)), byte =>
      byte.toString(16).padStart(2, '0')
    ).join('')
  );
  // Placing the order empties the cart. Without this the empty cart below would
  // send the customer to the menu instead of their confirmation.
  const [isPlaced, setIsPlaced] = useState(false);

  // Initialize cart sync when component mounts
  useEffect(() => {
    const initializeCheckout = async () => {
      if (isAuthenticated && cartIsAuthenticated) {
        try {
          // Sync cart with server to ensure we have the latest data
          await syncCart();
        } catch (error) {
          console.error('Failed to sync cart for checkout:', error);
        }
      }
      setIsInitializing(false);
    };

    initializeCheckout();
  }, [isAuthenticated, cartIsAuthenticated, syncCart]);

  const cartIsEmpty = items.length === 0;
  const shouldLeave = !isInitializing && (cartIsEmpty || !isAuthenticated);

  // Derived from subscribed state rather than useCartStore.getState(), which
  // reads once at render and never updates when the cart changes. The delivery
  // fee follows the chosen fulfilment method, so this panel and OrderSummary
  // agree — they previously disagreed on pickup, where the sidebar still
  // charged for delivery.
  const subtotal = items.reduce((sum, item) => sum + item.totalPrice, 0);
  const tax = calculateTax(subtotal);
  const deliveryFee = calculateDeliveryFee(
    checkoutData.deliveryType === 'pickup' ? 'PICKUP' : 'DELIVERY'
  );
  const total = subtotal + tax + deliveryFee;

  // Navigation belongs in an effect. Calling router.push() during render makes
  // React warn about updating another component while rendering this one, and
  // can loop.
  useEffect(() => {
    if (isInitializing || isPlaced) return;
    if (!isAuthenticated) {
      router.replace('/auth/login?redirect=/checkout');
    } else if (cartIsEmpty) {
      router.replace('/menu');
    }
  }, [isInitializing, isPlaced, isAuthenticated, cartIsEmpty, router]);

  // Show loading state during initialization, and while the redirect above is
  // in flight, so the empty checkout never flashes.
  if (isInitializing || isPlaced || shouldLeave) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <div className="text-center">
          <div className="border-primary mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-b-2"></div>
          <p className="text-gray-600">
            {isPlaced ? 'Opening your order...' : 'Preparing your order...'}
          </p>
        </div>
      </div>
    );
  }

  // Show sync error if there's an issue
  if (syncError) {
    return (
      <div className="mx-auto max-w-md">
        <Card>
          <CardContent className="pt-6">
            <div className="text-center">
              <AlertCircle className="mx-auto mb-4 h-12 w-12 text-red-500" />
              <h3 className="mb-2 text-lg font-semibold">Cart Sync Error</h3>
              <p className="mb-4 text-gray-600">
                We couldn&apos;t sync your cart with the server. Please try
                again.
              </p>
              <div className="space-y-2">
                <Button
                  onClick={() => syncCart()}
                  disabled={isSyncing}
                  className="w-full"
                >
                  {isSyncing ? 'Syncing...' : 'Retry Sync'}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => router.push('/menu')}
                  className="w-full"
                >
                  Back to Menu
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const steps = [
    { id: 'delivery', title: 'Delivery Method', icon: Truck },
    { id: 'address', title: 'Address', icon: CheckCircle },
    { id: 'scheduling', title: 'Schedule', icon: Calendar },
    { id: 'summary', title: 'Review & Confirm', icon: CreditCard },
  ];

  const currentStepIndex = steps.findIndex(step => step.id === currentStep);

  const handleNext = () => {
    const nextIndex = currentStepIndex + 1;
    if (nextIndex < steps.length) {
      setCurrentStep(steps[nextIndex].id as CheckoutStep);
    }
  };

  const handleBack = () => {
    const prevIndex = currentStepIndex - 1;
    if (prevIndex >= 0) {
      setCurrentStep(steps[prevIndex].id as CheckoutStep);
    }
  };

  const updateCheckoutData = (data: Partial<CheckoutData>) => {
    setCheckoutData(prev => ({ ...prev, ...data }));
  };

  const renderStepContent = () => {
    switch (currentStep) {
      case 'delivery':
        return (
          <DeliverySelection
            selectedType={checkoutData.deliveryType}
            onSelect={type => updateCheckoutData({ deliveryType: type })}
            onNext={handleNext}
          />
        );
      case 'address':
        return (
          <AddressForm
            deliveryType={checkoutData.deliveryType}
            selectedAddress={checkoutData.deliveryAddress}
            onAddressSelect={address =>
              updateCheckoutData({ deliveryAddress: address })
            }
            onNext={handleNext}
            onBack={handleBack}
          />
        );
      case 'scheduling':
        return (
          <OrderScheduling
            scheduledFor={checkoutData.scheduledFor}
            onScheduleSelect={date =>
              updateCheckoutData({ scheduledFor: date })
            }
            onNext={handleNext}
            onBack={handleBack}
          />
        );
      case 'summary':
        return (
          <OrderSummary
            checkoutData={checkoutData}
            checkoutKey={checkoutKey}
            onBack={handleBack}
            onPlaced={() => setIsPlaced(true)}
            onSpecialInstructionsChange={instructions =>
              updateCheckoutData({ specialInstructions: instructions })
            }
          />
        );
      default:
        return null;
    }
  };

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
      {/* Progress Steps */}
      <div className="lg:col-span-3">
        <div className="mb-8 flex items-center justify-between">
          {steps.map((step, index) => {
            const Icon = step.icon;
            const isActive = index === currentStepIndex;
            const isCompleted = index < currentStepIndex;

            return (
              <div key={step.id} className="flex items-center">
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-full border-2 transition-colors ${
                    isActive
                      ? 'border-primary bg-primary text-white'
                      : isCompleted
                        ? 'border-green-500 bg-green-500 text-white'
                        : 'border-gray-300 bg-white text-gray-400'
                  } `}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="ml-3">
                  <p
                    className={`text-sm font-medium ${
                      isActive
                        ? 'text-primary'
                        : isCompleted
                          ? 'text-green-600'
                          : 'text-gray-500'
                    }`}
                  >
                    {step.title}
                  </p>
                </div>
                {index < steps.length - 1 && (
                  <div
                    className={`mx-4 h-0.5 w-16 transition-colors ${isCompleted ? 'bg-green-500' : 'bg-gray-300'} `}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Content */}
      <div className="lg:col-span-2">
        <Card>
          <CardHeader>
            <CardTitle>{steps[currentStepIndex].title}</CardTitle>
          </CardHeader>
          <CardContent>{renderStepContent()}</CardContent>
        </Card>
      </div>

      {/* Order Summary Sidebar */}
      <div className="lg:col-span-1">
        <Card className="sticky top-4">
          <CardHeader>
            <CardTitle>Order Summary</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {items.map(item => (
                <div key={item.id} className="flex items-start justify-between">
                  <div className="flex-1">
                    <p className="text-sm font-medium">
                      {item.quantity}x {item.name}
                    </p>
                    <p className="text-xs text-gray-500">
                      {item.selectedCustomizations.length > 0 &&
                        'With customizations'}
                    </p>
                  </div>
                  <p className="font-medium">
                    {format(Number(item.totalPrice))}
                  </p>
                </div>
              ))}

              <div className="space-y-2 border-t pt-4">
                <div className="flex justify-between text-sm">
                  <span>Subtotal</span>
                  <span>{format(Number(subtotal))}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span>Tax</span>
                  <span>{format(Number(tax))}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span>
                    {checkoutData.deliveryType === 'delivery'
                      ? 'Delivery Fee'
                      : 'Service Fee'}
                  </span>
                  <span>
                    {deliveryFee > 0 ? format(Number(deliveryFee)) : 'Free'}
                  </span>
                </div>
                <div className="flex justify-between border-t pt-2 text-lg font-bold">
                  <span>Total</span>
                  <span>{format(Number(total))}</span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
