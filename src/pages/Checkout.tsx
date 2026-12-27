import { useState, useEffect, useMemo, useRef } from "react";
import { useParams, useNavigate, useSearchParams, Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { db, auth, handleFirestoreError, OperationType } from "../lib/convexDb";
import { useSettings } from "../lib/SettingsContext";
import { DEFAULT_BRAND_NAME } from "../lib/brandDefaults";
import { formatPageTitle } from "../lib/seoUtils";
import {
  doc,
  getDoc,
  collection,
  addDoc,
  setDoc,
  updateDoc,
  serverTimestamp,
  query,
  where,
  getDocs,
  runTransaction,
  onSnapshot,
} from '../lib/convexDb';
import { Tour, TourPackage, Booking, AddOn, TransportOption, ExtendedItineraryStop, Coupon, UserProfile } from "../types";
import {
  ChevronRight,
  ChevronDown,
  Check,
  Clock,
  Info,
  ShieldCheck,
  CreditCard,
  Wallet,
  Banknote,
  DollarSign,
  Loader2,
  ArrowLeft,
  Calendar,
  Users,
  Baby,
  MapPin,
  Star,
  Plus,
  Minus,
  Tag,
  Database,
  ChevronLeft,
  Car,
  Bus,
  Sparkles,
  ExternalLink,
  Compass,
  Ticket,
} from "lucide-react";
import { PayPalScriptProvider, PayPalButtons } from "@paypal/react-paypal-js";
import { cn, parseMeetingPoint } from "../lib/utils";
import FormattedPrice from "../components/FormattedPrice";
import { useCurrency } from "../lib/CurrencyContext";
import { motion, AnimatePresence } from "motion/react";
import { sendBookingEmail } from "../lib/emailService";
import { sendWhatsAppNotification } from "../lib/whatsappService";
import SmartImage from "../components/SmartImage";
import SingleTandemPriceTable from "../components/TourDetails/SingleTandemPriceTable";
import { DEFAULT_TOUR_TIME_SLOTS } from "../components/TourDetails/PackageSliderSection";
import {
  resolvePackageBookingModel,
  normalizeSingleTandemPricing,
  calculateSingleTandemBreakdown,
  getSingleTandemStartingRates,
  getPackageStartingPriceInfo,
  formatRideOptionsSummary,
  isSingleTandemBooking,
} from "../lib/pricingUtils";
import {
  getPackageLogisticsInfo,
  resolveTourVehicleUpgrades,
  resolveTourExtendedStops,
  calculateVehicleUpgradeTotal,
  calculateExtendedStopTotal,
  ADDON_CATEGORY_LABELS,
} from "../lib/packageLogistics";

type CheckoutStep = "selection" | "addons" | "customer" | "payment";
type PaymentMethod = "card" | "paypal" | "bank_transfer" | "pay_on_arrival";

const CHECKOUT_STEPS: {
  id: CheckoutStep | "confirmation";
  label: string;
  shortLabel: string;
}[] = [
  { id: "selection", label: "Pick a package", shortLabel: "Package" },
  { id: "addons", label: "Customize trip", shortLabel: "Customize" },
  { id: "customer", label: "Guest Info", shortLabel: "Guest" },
  { id: "payment", label: "Payment", shortLabel: "Payment" },
  { id: "confirmation", label: "Confirmation", shortLabel: "Done" },
];

interface CountryWithPhoneCode {
  name: string;
  dialCode: string;
}

const COUNTRIES_WITH_CODES: CountryWithPhoneCode[] = [
  { name: "Indonesia", dialCode: "+62" },
  { name: "Australia", dialCode: "+61" },
  { name: "United States", dialCode: "+1" },
  { name: "United Kingdom", dialCode: "+44" },
  { name: "Singapore", dialCode: "+65" },
  { name: "Malaysia", dialCode: "+60" },
  { name: "Germany", dialCode: "+49" },
  { name: "France", dialCode: "+33" },
  { name: "Japan", dialCode: "+81" },
  { name: "India", dialCode: "+91" },
  { name: "Netherlands", dialCode: "+31" },
  { name: "New Zealand", dialCode: "+64" },
  { name: "Canada", dialCode: "+1" },
  { name: "South Korea", dialCode: "+82" },
  { name: "China", dialCode: "+86" },
  { name: "Russia", dialCode: "+7" },
  { name: "Afghanistan", dialCode: "+93" },
  { name: "Albania", dialCode: "+355" },
  { name: "Algeria", dialCode: "+213" },
  { name: "Andorra", dialCode: "+376" },
  { name: "Angola", dialCode: "+244" },
  { name: "Argentina", dialCode: "+54" },
  { name: "Armenia", dialCode: "+374" },
  { name: "Austria", dialCode: "+43" },
  { name: "Azerbaijan", dialCode: "+994" },
  { name: "Bahamas", dialCode: "+1" },
  { name: "Bahrain", dialCode: "+973" },
  { name: "Bangladesh", dialCode: "+880" },
  { name: "Belarus", dialCode: "+375" },
  { name: "Belgium", dialCode: "+32" },
  { name: "Belize", dialCode: "+501" },
  { name: "Benin", dialCode: "+229" },
  { name: "Bhutan", dialCode: "+975" },
  { name: "Bolivia", dialCode: "+591" },
  { name: "Bosnia and Herzegovina", dialCode: "+387" },
  { name: "Botswana", dialCode: "+267" },
  { name: "Brazil", dialCode: "+55" },
  { name: "Brunei", dialCode: "+673" },
  { name: "Bulgaria", dialCode: "+359" },
  { name: "Cambodia", dialCode: "+855" },
  { name: "Cameroon", dialCode: "+237" },
  { name: "Chile", dialCode: "+56" },
  { name: "Colombia", dialCode: "+57" },
  { name: "Costa Rica", dialCode: "+506" },
  { name: "Croatia", dialCode: "+385" },
  { name: "Cuba", dialCode: "+53" },
  { name: "Cyprus", dialCode: "+357" },
  { name: "Czech Republic", dialCode: "+420" },
  { name: "Denmark", dialCode: "+45" },
  { name: "Ecuador", dialCode: "+593" },
  { name: "Egypt", dialCode: "+20" },
  { name: "El Salvador", dialCode: "+503" },
  { name: "Estonia", dialCode: "+372" },
  { name: "Ethiopia", dialCode: "+251" },
  { name: "Fiji", dialCode: "+679" },
  { name: "Finland", dialCode: "+358" },
  { name: "Georgia", dialCode: "+995" },
  { name: "Ghana", dialCode: "+233" },
  { name: "Greece", dialCode: "+30" },
  { name: "Guatemala", dialCode: "+502" },
  { name: "Honduras", dialCode: "+504" },
  { name: "Hong Kong", dialCode: "+852" },
  { name: "Hungary", dialCode: "+36" },
  { name: "Iceland", dialCode: "+354" },
  { name: "Iran", dialCode: "+98" },
  { name: "Iraq", dialCode: "+964" },
  { name: "Ireland", dialCode: "+353" },
  { name: "Israel", dialCode: "+972" },
  { name: "Italy", dialCode: "+39" },
  { name: "Jamaica", dialCode: "+1" },
  { name: "Jordan", dialCode: "+962" },
  { name: "Kazakhstan", dialCode: "+7" },
  { name: "Kenya", dialCode: "+254" },
  { name: "Kuwait", dialCode: "+965" },
  { name: "Laos", dialCode: "+856" },
  { name: "Latvia", dialCode: "+371" },
  { name: "Lebanon", dialCode: "+961" },
  { name: "Lithuania", dialCode: "+370" },
  { name: "Luxembourg", dialCode: "+352" },
  { name: "Macau", dialCode: "+853" },
  { name: "Macedonia", dialCode: "+389" },
  { name: "Madagascar", dialCode: "+261" },
  { name: "Maldives", dialCode: "+960" },
  { name: "Malta", dialCode: "+356" },
  { name: "Mauritius", dialCode: "+230" },
  { name: "Mexico", dialCode: "+52" },
  { name: "Moldova", dialCode: "+373" },
  { name: "Monaco", dialCode: "+377" },
  { name: "Mongolia", dialCode: "+976" },
  { name: "Montenegro", dialCode: "+382" },
  { name: "Morocco", dialCode: "+212" },
  { name: "Myanmar", dialCode: "+95" },
  { name: "Nepal", dialCode: "+977" },
  { name: "Nicaragua", dialCode: "+505" },
  { name: "Nigeria", dialCode: "+234" },
  { name: "Norway", dialCode: "+47" },
  { name: "Oman", dialCode: "+968" },
  { name: "Pakistan", dialCode: "+92" },
  { name: "Palestine", dialCode: "+970" },
  { name: "Panama", dialCode: "+507" },
  { name: "Paraguay", dialCode: "+595" },
  { name: "Peru", dialCode: "+51" },
  { name: "Philippines", dialCode: "+63" },
  { name: "Poland", dialCode: "+48" },
  { name: "Portugal", dialCode: "+351" },
  { name: "Qatar", dialCode: "+974" },
  { name: "Romania", dialCode: "+40" },
  { name: "Saudi Arabia", dialCode: "+966" },
  { name: "Senegal", dialCode: "+221" },
  { name: "Serbia", dialCode: "+381" },
  { name: "Slovakia", dialCode: "+421" },
  { name: "Slovenia", dialCode: "+386" },
  { name: "South Africa", dialCode: "+27" },
  { name: "Spain", dialCode: "+34" },
  { name: "Sri Lanka", dialCode: "+94" },
  { name: "Sweden", dialCode: "+46" },
  { name: "Switzerland", dialCode: "+41" },
  { name: "Taiwan", dialCode: "+886" },
  { name: "Thailand", dialCode: "+66" },
  { name: "Turkey", dialCode: "+90" },
  { name: "Ukraine", dialCode: "+380" },
  { name: "United Arab Emirates", dialCode: "+971" },
  { name: "Uruguay", dialCode: "+598" },
  { name: "Uzbekistan", dialCode: "+998" },
  { name: "Venezuela", dialCode: "+58" },
  { name: "Vietnam", dialCode: "+84" },
  { name: "Zimbabwe", dialCode: "+263" },
  { name: "Other", dialCode: "" }
];

export const getInternationalPhoneNumber = (phone: string, countryName: string): string => {
  if (!phone) return "";
  const cleanedPhone = phone.trim();
  
  // Find country dial code
  const country = COUNTRIES_WITH_CODES.find(c => c.name === countryName);
  if (!country || !country.dialCode) {
    if (cleanedPhone.startsWith("+")) return cleanedPhone;
    return cleanedPhone;
  }
  
  const dialCode = country.dialCode;
  const cleanDial = dialCode.replace(/\D/g, "");
  const cleanPhone = cleanedPhone.replace(/\D/g, "");
  
  if (cleanPhone.startsWith(cleanDial)) {
    return `+${cleanPhone}`;
  }
  
  if (cleanPhone.startsWith("0")) {
    return `+${cleanDial}${cleanPhone.substring(1)}`;
  }
  
  return `+${cleanDial}${cleanPhone}`;
};

export default function Checkout() {
  const { tourId } = useParams();
  const { formatPrice } = useCurrency();
  const { settings } = useSettings();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [tour, setTour] = useState<Tour | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [existingBooking, setExistingBooking] = useState<Booking | null>(null);
  const [loading, setLoading] = useState(true);
  const hasPreselectedOptions = Boolean(
    searchParams.get("date") && searchParams.get("package"),
  );
  const parseStepParam = (raw: string | null): CheckoutStep => {
    if (raw === "selection" || raw === "addons" || raw === "customer" || raw === "payment") {
      return raw;
    }
    return hasPreselectedOptions ? "addons" : "selection";
  };
  const [step, setStep] = useState<CheckoutStep>(() =>
    parseStepParam(searchParams.get("step")),
  );
  const [isBooking, setIsBooking] = useState(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  // Sync step to URL
  useEffect(() => {
    const currentStep = parseStepParam(searchParams.get("step"));
    if (currentStep !== step) {
      setStep(currentStep);
    }
  }, [searchParams, hasPreselectedOptions]);

  const validateStep = (currentStep: CheckoutStep): { isValid: boolean; error: string | null } => {
    if (currentStep === "selection") {
      if (!date) return { isValid: false, error: "Please select a date" };
      if (!selectedPackage) return { isValid: false, error: "Please select a tour package" };
      if (tour?.timeSlots?.length && !selectedTime) return { isValid: false, error: "Please select a time slot" };
      if (activeBookingModel === "single_tandem") {
        if (singleTandemCalc.totalUnits === 0) {
          return { isValid: false, error: "Please select at least one Single or Tandem unit" };
        }
      } else {
        if (adults + children === 0) return { isValid: false, error: "Please add at least one traveler" };
        if (selectedPackage && selectedPackage.tiers && selectedPackage.tiers.length > 0) {
          const minRequired = Math.min(...selectedPackage.tiers.map(t => t.minParticipants));
          const totalPax = adults + children;
          if (totalPax < minRequired) {
            return { isValid: false, error: `Minimum participants required for ${selectedPackage.name} is ${minRequired} people. Your current selection is ${totalPax} traveler(s).` };
          }
        }
      }
      if (spotsLeft !== null && effectiveTotalTravelers > spotsLeft) return { isValid: false, error: "Not enough spots available for this selection" };
    }

    if (currentStep === "addons") {
      if (selectedTransport && selectedTransport.maxCapacity && effectiveTotalTravelers > selectedTransport.maxCapacity) {
        return {
          isValid: false,
          error: `The selected vehicle upgrade (${selectedTransport.name}) accommodates up to ${selectedTransport.maxCapacity} passengers. Please choose a larger vehicle or keep the included transport.`,
        };
      }
    }

    if (currentStep === "customer") {
      const { fullName, email, phone, nationality } = customerData;
      if (!fullName.trim()) return { isValid: false, error: "Full name is required" };
      if (!email.trim()) return { isValid: false, error: "Email is required" };
      if (!phone.trim()) return { isValid: false, error: "Phone number is required" };
      if (!nationality.trim()) return { isValid: false, error: "Nationality is required" };
      if (needsPickupAddress && !customerData.pickupAddress.trim()) {
        return { isValid: false, error: "Please enter your hotel, villa, or airport pickup address" };
      }

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (email.trim() && !emailRegex.test(email)) return { isValid: false, error: "Invalid email format" };
    }

    return { isValid: true, error: null };
  };

  const updateStep = (newStep: CheckoutStep) => {
    // Determine the direction
    const steps: CheckoutStep[] = ["selection", "addons", "customer", "payment"];
    const currentIndex = steps.indexOf(step);
    const targetIndex = steps.indexOf(newStep);

    // If moving forward, validate current step
    if (targetIndex > currentIndex) {
      const validation = validateStep(step);
      if (!validation.isValid) {
        setValidationErrors([validation.error!]);
        
        // Find the element to scroll to
        let elementId = "";
        if (validation.error?.includes("date")) elementId = "date-picker-mobile";
        if (validation.error?.includes("package")) elementId = "package-selection";
        if (validation.error?.includes("time")) elementId = "time-selection";
        if (validation.error?.includes("traveler")) elementId = "traveler-selection-mobile";
        if (validation.error?.toLowerCase().includes("vehicle")) {
          elementId = "transport-upgrade-selection";
        }
        if (
          validation.error?.toLowerCase().includes("pickup") ||
          validation.error?.toLowerCase().includes("hotel")
        ) {
          elementId = "pickup-address-field";
        }
        
        const element = elementId ? document.getElementById(elementId) : null;
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        return;
      }
    }

    setStep(newStep);
    setValidationErrors([]);
    const newParams = new URLSearchParams(searchParams);
    newParams.set("step", newStep);
    navigate({ search: newParams.toString() }, { replace: false });
    window.scrollTo(0, 0);
  };

  const validateCustomerData = () => {
    const res = validateStep("customer");
    if (!res.isValid && res.error) {
      setValidationErrors([res.error]);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return false;
    }
    setValidationErrors([]);
    return true;
  };

  // URL Params
  const dateFromUrl = searchParams.get("date") || "";
  const adultsFromUrl = parseInt(searchParams.get("adults") || "1");
  const childrenFromUrl = parseInt(searchParams.get("children") || "0");
  const timeFromUrl = searchParams.get("time") || "";
  const bookingModelFromUrl = searchParams.get("bookingModel");
  const singleCountFromUrl = Math.max(0, parseInt(searchParams.get("singleCount") || "0", 10) || 0);
  const tandemCountFromUrl = Math.max(0, parseInt(searchParams.get("tandemCount") || "0", 10) || 0);

  // Local State
  const [date, setDate] = useState(dateFromUrl);
  const [adults, setAdults] = useState(adultsFromUrl);
  const [children, setChildren] = useState(childrenFromUrl);
  const [activeBookingModel, setActiveBookingModel] = useState<"tiered" | "single_tandem">(
    bookingModelFromUrl === "single_tandem" ? "single_tandem" : "tiered"
  );
  const [singleCount, setSingleCount] = useState(singleCountFromUrl);
  const [tandemCount, setTandemCount] = useState(tandemCountFromUrl);
  const [selectedTime, setSelectedTime] = useState(timeFromUrl);

  const effectiveTimeSlots = useMemo(() => {
    const configured = Array.isArray(tour?.timeSlots)
      ? tour.timeSlots.map((s) => String(s || "").trim()).filter(Boolean)
      : [];
    return configured.length > 0 ? configured : DEFAULT_TOUR_TIME_SLOTS;
  }, [tour?.timeSlots]);

  useEffect(() => {
    if (!selectedTime && effectiveTimeSlots.length > 0) {
      setSelectedTime(effectiveTimeSlots[0]);
    }
  }, [effectiveTimeSlots, selectedTime]);
  const [showDetailsText, setShowDetailsText] = useState<Record<string, boolean>>({});

  const toggleDetailsText = (packageName: string) => {
    setShowDetailsText(prev => ({
      ...prev,
      [packageName]: !prev[packageName]
    }));
  };
  const [selectedPackage, setSelectedPackage] = useState<TourPackage | null>(
    null,
  );
  const [selectedTransport, setSelectedTransport] = useState<TransportOption | null>(null);
  const [selectedExtendedStopIds, setSelectedExtendedStopIds] = useState<string[]>([]);
  const [globalTransports, setGlobalTransports] = useState<TransportOption[]>([]);
  const [selectedAddOns, setSelectedAddOns] = useState<
    { id: string; name: string; price: number; quantity: number; unit?: AddOn["unit"]; image?: string }[]
  >([]);
  const [customerData, setCustomerData] = useState({
    fullName: auth.currentUser?.displayName || "",
    email: auth.currentUser?.email || "",
    phone: "",
    nationality: "",
    pickupAddress: "",
    specialRequirements: "",
  });

  const setCustomerDataFromBooking = (data: Booking['customerData']) => {
    setCustomerData({
      fullName: data.fullName || "",
      email: data.email || "",
      phone: data.phone || "",
      nationality: data.nationality || "",
      pickupAddress: data.pickupAddress || "",
      specialRequirements: data.specialRequirements || "",
    });
  };

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("card");
  const [expandedPackage, setExpandedPackage] = useState<string | null>(null);
  const [pricingTiersExpanded, setPricingTiersExpanded] = useState<string | null>(null);
  const [expandedAddOn, setExpandedAddOn] = useState<string | null>(null);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [showMobileSummary, setShowMobileSummary] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [currentMonth, setCurrentMonth] = useState(new Date());

  // Inventory tracking
  const [currentInventory, setCurrentInventory] = useState<{ bookedCount: number; max: number } | null>(null);

  useEffect(() => {
    if (!tour || !date) {
      setCurrentInventory(null);
      return;
    }
    const hasConfiguredTimeSlots = Array.isArray(tour.timeSlots) && tour.timeSlots.length > 0;
    const slotKey = hasConfiguredTimeSlots && selectedTime ? selectedTime : 'daily';
    const inventoryId = `${tour.id}_${date}_${slotKey}`;
    const unsub = onSnapshot(doc(db, "inventory", inventoryId), (snapshot) => {
       if (snapshot.exists()) {
          const data = snapshot.data();
          setCurrentInventory({ bookedCount: data.bookedCount, max: data.maxCapacity });
       } else {
          setCurrentInventory({ 
            bookedCount: 0, 
            max: (hasConfiguredTimeSlots && tour.slotCapacity && selectedTime) ? tour.slotCapacity : (tour.maxCapacity || 999) 
          });
       }
    });
    return () => unsub();
  }, [tour, date, selectedTime]);

  const spotsLeft = currentInventory ? Math.max(0, currentInventory.max - currentInventory.bookedCount) : null;
  const isSoldOut = spotsLeft !== null && spotsLeft <= 0;
  const isLowCapacity = spotsLeft !== null && spotsLeft > 0 && spotsLeft <= 5;

  const selectedPackageModel = useMemo(
    () => resolvePackageBookingModel(selectedPackage, tour),
    [selectedPackage, tour]
  );

  const singleTandemConfig = useMemo(
    () => normalizeSingleTandemPricing(selectedPackage?.singleTandem),
    [selectedPackage]
  );

  const singleTandemCalc = useMemo(
    () => calculateSingleTandemBreakdown(selectedPackage?.singleTandem, singleCount, tandemCount),
    [selectedPackage, singleCount, tandemCount]
  );

  const effectiveTotalTravelers =
    activeBookingModel === "single_tandem"
      ? singleTandemCalc.totalTravelers
      : adults + children;

  // Keep active booking model aligned whenever the selected package changes
  useEffect(() => {
    if (!selectedPackage) return;
    const pkgModel = resolvePackageBookingModel(selectedPackage, tour);
    if (pkgModel === "tiered" && activeBookingModel !== "tiered") {
      setActiveBookingModel("tiered");
    } else if (pkgModel === "single_tandem" && activeBookingModel !== "single_tandem") {
      setActiveBookingModel("single_tandem");
    }
    const cfg = normalizeSingleTandemPricing(selectedPackage.singleTandem);
    if (pkgModel === "single_tandem" || activeBookingModel === "single_tandem") {
      const nextSingle = cfg.singleEnabled ? singleCount : 0;
      const nextTandem = cfg.tandemEnabled ? tandemCount : 0;
      if (nextSingle !== singleCount) setSingleCount(nextSingle);
      if (nextTandem !== tandemCount) setTandemCount(nextTandem);
      if (nextSingle === 0 && nextTandem === 0) {
        if (cfg.singleEnabled) setSingleCount(1);
        else if (cfg.tandemEnabled) setTandemCount(1);
      }
    }
  }, [selectedPackage, tour, activeBookingModel]);

  const isUnderMinParticipants = useMemo(() => {
    if (activeBookingModel === "single_tandem") return false;
    if (!selectedPackage || !selectedPackage.tiers || selectedPackage.tiers.length === 0) return false;
    const minRequired = Math.min(...selectedPackage.tiers.map(t => t.minParticipants));
    return (adults + children) < minRequired;
  }, [selectedPackage, adults, children, activeBookingModel]);

  // Coupon State
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const [couponError, setCouponError] = useState<React.ReactNode>(null);
  const [isValidatingCoupon, setIsValidatingCoupon] = useState(false);
  const [paypalError, setPaypalError] = useState<string | null>(null);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [paymentSettings, setPaymentSettings] = useState<{
    paypalClientId: string;
    paypalSandboxClientId?: string;
    paypalMode?: 'live' | 'sandbox';
    isPaypalEnabled: boolean;
    creditCardEnabled: boolean;
    isBankTransferEnabled?: boolean;
    isPayOnArrivalEnabled?: boolean;
    bankName?: string;
    accountNumber?: string;
    swiftCode?: string;
    accountHolder?: string;
    bankInstructions?: string;
  } | null>(null);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const docRef = doc(db, "settings", "payment");
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const settings = docSnap.data() as any;
          setPaymentSettings(settings);
        }
      } catch (err) {
        console.error("Error fetching payment settings", err);
      }
    };
    fetchSettings();
  }, []);

  useEffect(() => {
    const fetchUserProfile = async () => {
      if (auth.currentUser) {
        try {
          const userDoc = await getDoc(doc(db, "users", auth.currentUser.uid));
          if (userDoc.exists()) {
            setUserProfile({ uid: userDoc.id, ...userDoc.data() } as UserProfile);
          }
        } catch (error) {
          console.error("Error fetching user profile", error);
        }
      } else {
        setUserProfile(null);
      }
    };
    fetchUserProfile();
  }, [auth.currentUser]);

  useEffect(() => {
    const fetchTourAndBooking = async () => {
      const bId = searchParams.get("bookingId");
      let tourToFetchId = tourId;

      try {
        let loadedBooking: Booking | null = null;
        if (bId) {
          const bToken = searchParams.get("token") || "";
          let bData: Booking | null = null;
          try {
            const bookingSnap = await getDoc(doc(db, "bookings", bId));
            if (bookingSnap.exists()) {
              bData = { id: bookingSnap.id, ...bookingSnap.data() } as Booking;
            }
          } catch {
            // Fall back to verified voucher API for guest links
          }
          if (!bData) {
            const voucherUrl = bToken
              ? `/api/bookings/voucher/${encodeURIComponent(bId)}?token=${encodeURIComponent(bToken)}`
              : `/api/bookings/voucher/${encodeURIComponent(bId)}`;
            const vRes = await fetch(voucherUrl, { credentials: "same-origin" });
            if (vRes.ok) {
              const vJson = await vRes.json().catch(() => ({}));
              if (vJson?.booking) bData = vJson.booking as Booking;
            }
          }
          if (bData) {
            loadedBooking = bData;
            setExistingBooking(bData);
            tourToFetchId = bData.tourId;
            
            // Set initial state from booking
            setDate(bData.date);
            setAdults(bData.participants.adults);
            setChildren(bData.participants.children);
            if (isSingleTandemBooking(bData) && bData.rideOptions) {
              setActiveBookingModel("single_tandem");
              setSingleCount(bData.rideOptions.singleCount || 0);
              setTandemCount(bData.rideOptions.tandemCount || 0);
            }
            setSelectedTime(bData.time || "");
            setCustomerDataFromBooking(bData.customerData);
            setSelectedAddOns(bData.selectedAddOns || []);
            if (Array.isArray(bData.selectedExtendedStops)) {
              setSelectedExtendedStopIds(bData.selectedExtendedStops.map((s) => s.id));
            }
            if (bData.selectedTransport && bData.selectedTransport.type !== "meet") {
              setSelectedTransport(bData.selectedTransport);
            }
            
            // If it's an upgrade, we might want to jump directly to payment or customer details
            if (searchParams.get("upgrade") === "true") {
               setStep("payment");
            }
          }
        }

        if (!tourToFetchId) return;
        const docRef = doc(db, "tours", tourToFetchId);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const tourData = { id: docSnap.id, ...docSnap.data() } as Tour;
          setTour(tourData);
          if (!selectedTime && tourData.timeSlots && tourData.timeSlots.length > 0) {
            setSelectedTime(tourData.timeSlots[0]);
          }
          
          const targetPkgName = loadedBooking?.packageName || searchParams.get("package");
          if (tourData.packages?.length) {
            const pkg = targetPkgName
              ? tourData.packages.find(p => p.name === targetPkgName) || tourData.packages[0]
              : tourData.packages[0];
            if (pkg) {
              setSelectedPackage(pkg);
              setExpandedPackage(pkg.name);
              const resolvedModel = resolvePackageBookingModel(pkg, tourData);
              const urlWantsST = searchParams.get("bookingModel") === "single_tandem";
              const bookingWantsST = isSingleTandemBooking(loadedBooking);
              const shouldUseST =
                resolvedModel === "single_tandem" ||
                (resolvedModel === "both" && (urlWantsST || bookingWantsST));
              setActiveBookingModel(shouldUseST ? "single_tandem" : "tiered");
              if (shouldUseST && !bookingWantsST && singleCountFromUrl === 0 && tandemCountFromUrl === 0) {
                const cfg = normalizeSingleTandemPricing(pkg.singleTandem);
                if (cfg.singleEnabled) setSingleCount(1);
                else if (cfg.tandemEnabled) setTandemCount(1);
              }
            }
          }
        }
      } catch (error) {
        console.error("Error fetching data:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchTourAndBooking();
  }, [tourId, searchParams]);

  useEffect(() => {
    const fetchTransports = async () => {
      try {
        const snap = await getDocs(collection(db, "globalTransports"));
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as TransportOption));
        setGlobalTransports(list);
      } catch (error) {
        console.error("Error loading global transports:", error);
      }
    };
    fetchTransports();
  }, []);

  const packageLogistics = useMemo(
    () => getPackageLogisticsInfo(selectedPackage, tour),
    [selectedPackage, tour]
  );

  const availableVehicleUpgrades = useMemo(() => {
    if (!packageLogistics.allowTransportUpgrade) return [];
    const resolved = resolveTourVehicleUpgrades(tour, globalTransports);
    if (resolved.length > 0) return resolved;
    const legacy = Array.isArray((tour as any)?.transports)
      ? ((tour as any).transports as TransportOption[]).filter((t) => t && t.type !== "meet")
      : [];
    return legacy;
  }, [tour, globalTransports, packageLogistics.allowTransportUpgrade]);

  const availableExtendedStops = useMemo(() => {
    if (!packageLogistics.allowExtendedItinerary) return [];
    return resolveTourExtendedStops(tour);
  }, [tour, packageLogistics.allowExtendedItinerary]);

  const maxExtendedStops =
    tour?.maxExtendedStops && tour.maxExtendedStops > 0 ? tour.maxExtendedStops : 0;

  const selectedExtendedStops = useMemo(() => {
    return availableExtendedStops
      .filter((s) => selectedExtendedStopIds.includes(s.id))
      .map((s) => ({
        id: s.id,
        title: s.title,
        price: Number(s.price) || 0,
        unit: s.unit,
        extraDuration: s.extraDuration || "",
        quantity: s.unit === "per_person" ? Math.max(1, effectiveTotalTravelers) : 1,
        subtotal: calculateExtendedStopTotal(s, effectiveTotalTravelers),
        image: s.image || "",
      }));
  }, [availableExtendedStops, selectedExtendedStopIds, effectiveTotalTravelers]);

  const toggleExtendedStop = (stop: ExtendedItineraryStop) => {
    setSelectedExtendedStopIds((prev) => {
      if (prev.includes(stop.id)) {
        return prev.filter((id) => id !== stop.id);
      }
      if (maxExtendedStops > 0 && prev.length >= maxExtendedStops) {
        return prev;
      }
      return [...prev, stop.id];
    });
  };

  // Determine whether Step 3 Guest Info requires a Hotel / Villa / Airport pickup address
  const needsPickupAddress = useMemo(() => {
    if (packageLogistics.requiresPickupAddress) return true;
    if (
      selectedTransport &&
      packageLogistics.transferMode === "shared_transfer" &&
      selectedTransport.upgradesToPrivate !== false
    ) {
      return true;
    }
    return false;
  }, [packageLogistics, selectedTransport]);

  // Clear an active vehicle upgrade if the chosen package disallows upgrades or group exceeds vehicle capacity
  useEffect(() => {
    if (!selectedTransport) return;
    if (!packageLogistics.allowTransportUpgrade) {
      setSelectedTransport(null);
      return;
    }
    if (
      selectedTransport.maxCapacity !== undefined &&
      selectedTransport.maxCapacity !== null &&
      effectiveTotalTravelers > selectedTransport.maxCapacity
    ) {
      setSelectedTransport(null);
    }
  }, [packageLogistics.allowTransportUpgrade, selectedTransport, effectiveTotalTravelers]);

  // Clear selected extended stops if the chosen package disallows extended itinerary upgrades
  useEffect(() => {
    if (!packageLogistics.allowExtendedItinerary && selectedExtendedStopIds.length > 0) {
      setSelectedExtendedStopIds([]);
    }
  }, [packageLogistics.allowExtendedItinerary, selectedExtendedStopIds.length]);

  // Clear selected add-ons if the chosen package disallows add-ons / extras
  useEffect(() => {
    if (!packageLogistics.allowAddOns && selectedAddOns.length > 0) {
      setSelectedAddOns([]);
    }
  }, [packageLogistics.allowAddOns, selectedAddOns.length]);

  const applicableTier = useMemo(() => {
    if (!selectedPackage?.tiers || selectedPackage.tiers.length === 0) return null;
    const tiers = selectedPackage.tiers;
    // Base the "primary" tier display on adults count as requested
    const count = adults;
    const findTier = tiers.find(
      (t) => count >= t.minParticipants && count <= t.maxParticipants,
    );
    return findTier || (count < (tiers[0]?.minParticipants || 0) ? tiers[0] : tiers[tiers.length - 1]);
  }, [selectedPackage, adults]);

  const getLowestAdultPrice = (pkg: TourPackage) => {
    return getPackageStartingPriceInfo(pkg, 0, tour).price;
  };

  const calculatePackagePrice = (pkg: TourPackage) => {
    const pkgModel = resolvePackageBookingModel(pkg, tour);
    const useSingleTandem =
      pkgModel === "single_tandem" ||
      (pkgModel === "both" && activeBookingModel === "single_tandem");

    if (useSingleTandem) {
      const cfg = normalizeSingleTandemPricing(pkg.singleTandem);
      const effSingle =
        singleCount === 0 && tandemCount === 0 && cfg.singleEnabled ? 1 : singleCount;
      const effTandem =
        singleCount === 0 && tandemCount === 0 && !cfg.singleEnabled && cfg.tandemEnabled
          ? 1
          : tandemCount;
      return calculateSingleTandemBreakdown(pkg.singleTandem, effSingle, effTandem).total;
    }

    if (!pkg.tiers || pkg.tiers.length === 0) return 0;
    const tiers = pkg.tiers;
    
    // Calculate adult rate based on adults count ONLY
    const adultTier = tiers.find(
      (t) => adults >= t.minParticipants && adults <= t.maxParticipants,
    ) || (adults < (tiers[0]?.minParticipants || 0) ? tiers[0] : tiers[tiers.length - 1]);
    
    // Calculate child rate based on children count ONLY
    const childTier = children > 0 
      ? (tiers.find((t) => children >= t.minParticipants && children <= t.maxParticipants) || 
         (children < (tiers[0]?.minParticipants || 0) ? tiers[0] : tiers[tiers.length - 1]))
      : adultTier;

    const adultRate = adultTier?.adultPrice || 0;
    const childRate = childTier?.childPrice || 0;
    
    return adultRate * adults + childRate * children;
  };

  const handleApplyCoupon = async () => {
    if (!couponInput.trim() || !selectedPackage) return;
    setIsValidatingCoupon(true);
    setCouponError(null);
    try {
      const packageTotal = calculatePackagePrice(selectedPackage);
      const res = await fetch("/api/coupons/validate", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: JSON.stringify({
          code: couponInput.trim().toUpperCase(),
          packageTotal,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.valid || !data?.coupon) {
        setCouponError(data?.error || "Invalid or expired coupon code");
        setAppliedCoupon(null);
      } else {
        setAppliedCoupon({
          id: data.coupon.id,
          code: data.coupon.code,
          discountType: data.coupon.discountType,
          discountValue: data.coupon.discountValue,
          minBookingValue: data.coupon.minBookingValue,
          isActive: true,
        } as Coupon);
        setCouponInput("");
      }
    } catch {
      setCouponError("Failed to validate coupon");
    } finally {
      setIsValidatingCoupon(false);
    }
  };

  const summary = useMemo(() => {
    if (!selectedPackage)
      return {
        packageTotal: 0,
        transportTotal: 0,
        extendedItineraryTotal: 0,
        addonsTotal: 0,
        discount: 0,
        agentDiscount: 0,
        grandTotal: 0,
        amountToPay: 0,
        amountPaid: 0,
      };
    const packageTotal = calculatePackagePrice(selectedPackage);
    const addonsTotal = selectedAddOns.reduce(
      (sum, addon) => sum + addon.price * addon.quantity,
      0,
    );
    const extendedItineraryTotal = selectedExtendedStops.reduce(
      (sum, stop) => sum + stop.subtotal,
      0,
    );
    const transportTotal = calculateVehicleUpgradeTotal(
      selectedTransport,
      effectiveTotalTravelers,
    );

    let discount = 0;
    let agentDiscount = 0;

    if (userProfile?.role === "agent" && userProfile.discountRate) {
      agentDiscount = (packageTotal * userProfile.discountRate) / 100;
      discount = agentDiscount;
    } else if (appliedCoupon) {
      if (appliedCoupon.discountType === "percentage") {
        discount = (packageTotal * appliedCoupon.discountValue) / 100;
      } else {
        discount = appliedCoupon.discountValue;
      }
    } else if (existingBooking?.discountAmount) {
      // Keep existing discount if applicable
      discount = existingBooking.discountAmount;
    }

    const grandTotal = Math.max(
      0,
      packageTotal + addonsTotal + extendedItineraryTotal + transportTotal - discount,
    );
    const amountPaid = (existingBooking?.proposedUpdate?.oldTotal !== undefined) 
      ? existingBooking.proposedUpdate.oldTotal 
      : (existingBooking?.totalAmount || 0);

    const amountToPay = existingBooking ? Math.max(0, grandTotal - amountPaid) : grandTotal;

    return {
      packageTotal,
      transportTotal,
      extendedItineraryTotal,
      addonsTotal,
      discount,
      agentDiscount,
      grandTotal,
      amountToPay,
      amountPaid
    };
  }, [selectedPackage, selectedAddOns, selectedExtendedStops, selectedTransport, adults, children, activeBookingModel, singleCount, tandemCount, effectiveTotalTravelers, tour, appliedCoupon, existingBooking, userProfile]);

const days = useMemo(() => {
  const arr = [];
  const start = new Date();
  for (let i = 0; i < 14; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    arr.push(d);
  }
  return arr;
}, []);

  const { tourExtraItems, globalAddOnItems } = useMemo<{
    tourExtraItems: AddOn[];
    globalAddOnItems: AddOn[];
  }>(() => {
    if (!tour) return { tourExtraItems: [], globalAddOnItems: [] };

    const normalize = (item: AddOn): AddOn => ({
      ...item,
      id: item.id || item.name,
      price: Number(item.price) || 0,
      unit:
        item.unit === "per booking" ||
        item.unit === "per car" ||
        item.unit === "per item"
          ? item.unit
          : "per person",
      category: item.category || "other",
    });

    const globalIdSet = new Set(tour.addOnIds || []);
    const tourSpecific: AddOn[] = [];
    const seenTour = new Set<string>();

    for (const item of tour.customAddOns || []) {
      if (!item || !item.name) continue;
      const norm = normalize({ ...item, scope: "tour" });
      if (seenTour.has(norm.id)) continue;
      seenTour.add(norm.id);
      tourSpecific.push(norm);
    }

    const globals: AddOn[] = [];
    const globalSeen = new Set<string>();

    for (const item of tour.addOns || []) {
      if (!item || !item.name) continue;
      const norm = normalize(item);
      if (seenTour.has(norm.id)) continue;

      const isGlobal =
        item.scope === "global" ||
        globalIdSet.has(norm.id) ||
        (item.scope !== "tour" && !String(norm.id).startsWith("tour_addon_"));

      if (isGlobal) {
        if (globalSeen.has(norm.id)) continue;
        globalSeen.add(norm.id);
        globals.push({ ...norm, scope: "global" });
      } else {
        seenTour.add(norm.id);
        tourSpecific.push({ ...norm, scope: "tour" });
      }
    }

    return { tourExtraItems: tourSpecific, globalAddOnItems: globals };
  }, [tour]);

  const availableAddOns = useMemo<AddOn[]>(() => {
    if (!packageLogistics.allowAddOns) return [];
    return [...tourExtraItems, ...globalAddOnItems];
  }, [tourExtraItems, globalAddOnItems, packageLogistics.allowAddOns]);

  const hasCustomizationOptions =
    availableVehicleUpgrades.length > 0 ||
    availableExtendedStops.length > 0 ||
    availableAddOns.length > 0;

  const totalCustomizationsCount =
    (selectedTransport ? 1 : 0) +
    selectedExtendedStops.length +
    selectedAddOns.length;

  const setAddOnQuantity = (addon: AddOn, nextQty: number) => {
    const safeQty = Math.max(0, Math.min(99, Math.floor(nextQty)));
    setSelectedAddOns((prev) => {
      if (safeQty === 0) {
        return prev.filter((a) => a.id !== addon.id);
      }
      const exists = prev.some((a) => a.id === addon.id);
      if (exists) {
        return prev.map((a) =>
          a.id === addon.id ? { ...a, quantity: safeQty } : a
        );
      }
      return [
        ...prev,
        {
          id: addon.id,
          name: addon.name,
          price: addon.price,
          quantity: safeQty,
          unit: addon.unit,
          image: addon.image || "",
        },
      ];
    });
  };

  const toggleAddOn = (addon: AddOn) => {
    const existing = selectedAddOns.find((a) => a.id === addon.id);
    if (existing) {
      setAddOnQuantity(addon, 0);
    } else {
      const initialQty =
        addon.unit === "per person" ? Math.max(1, effectiveTotalTravelers) : 1;
      setAddOnQuantity(addon, initialQty);
    }
  };

  const updateAddOnQuantity = (addonId: string, delta: number) => {
    const targetAddon = availableAddOns.find((a) => a.id === addonId);
    const existing = selectedAddOns.find((a) => a.id === addonId);
    const currentQty = existing?.quantity || 0;
    const nextQty = currentQty + delta;
    if (targetAddon) {
      setAddOnQuantity(targetAddon, nextQty);
    } else if (nextQty <= 0) {
      setSelectedAddOns((prev) => prev.filter((a) => a.id !== addonId));
    } else {
      setSelectedAddOns((prev) =>
        prev.map((a) => (a.id === addonId ? { ...a, quantity: nextQty } : a))
      );
    }
  };

  const buildCheckoutPayload = () => {
    const customerEmailNormalized = customerData.email.trim().toLowerCase();
    return {
      tourId: tour?.id || "",
      packageName: selectedPackage?.name || "",
      date,
      time: selectedTime,
      bookingModel: activeBookingModel,
      adults,
      children,
      singleCount: singleTandemCalc.singleCount,
      tandemCount: singleTandemCalc.tandemCount,
      selectedTransportId: selectedTransport?.id || null,
      selectedExtendedStopIds: selectedExtendedStops.map((s) => s.id),
      selectedAddOns: selectedAddOns.map((a) => ({
        id: a.id,
        quantity: a.quantity,
      })),
      couponCode: appliedCoupon?.code || existingBooking?.couponCode || "",
      paymentMethod,
      ...(existingBooking?.id ? { existingBookingId: existingBooking.id } : {}),
      ...(searchParams.get("token") ? { existingBookingToken: searchParams.get("token") || "" } : {}),
      customerData: {
        ...customerData,
        phone: getInternationalPhoneNumber(customerData.phone, customerData.nationality),
        email: customerEmailNormalized,
      },
    };
  };

  const getCheckoutRequestHeaders = async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
    };
    try {
      const token = await auth.currentUser?.getIdToken?.();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Proceed as guest / cookie session
    }
    return headers;
  };

  const dispatchBookingNotifications = (
    finalBooking: Booking,
    isUpgrade: boolean,
    resolvedMethod: string
  ) => {
    if (isUpgrade) {
      void (async () => {
        const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
        await sendBookingEmail("booking_changed", finalBooking, {
          upgraded: true,
          upgradePaid: true,
        });
        await wait(650);
        await sendBookingEmail("admin_new_booking", finalBooking, {
          note: "UPGRADE PAID via " + resolvedMethod,
        });
        sendWhatsAppNotification("booking_status_updated", finalBooking).catch((err) => {
          console.error("Upgrade WhatsApp notification error:", err);
        });
      })();
      return;
    }

    const templateType =
      resolvedMethod === "bank_transfer" || resolvedMethod === "pay_on_arrival"
        ? "booking_pending"
        : "booking_confirmed";
    const hasSupplier = Boolean(
      (finalBooking as any).hasSupplier ||
        (finalBooking.supplierId && finalBooking.supplierId !== "admin") ||
        (finalBooking.supplierEmail && finalBooking.supplierEmail !== "")
    );
    void (async () => {
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
      try {
        await sendBookingEmail(templateType, finalBooking);
        await wait(650);
        await sendBookingEmail("admin_new_booking", finalBooking);
        if (hasSupplier) {
          await wait(650);
          await sendBookingEmail("supplier_new_booking", finalBooking);
        }
      } catch (err) {
        console.error("Booking email notification error:", err);
      }
    })();

    Promise.all([
      resolvedMethod !== "bank_transfer" && resolvedMethod !== "pay_on_arrival"
        ? sendWhatsAppNotification("booking_confirmation", finalBooking).catch((err) =>
            console.error("Send Customer WhatsApp Error:", err)
          )
        : Promise.resolve(),
      sendWhatsAppNotification("admin_notification", finalBooking).catch((err) =>
        console.error("Send Admin WhatsApp Error:", err)
      ),
    ]).catch((err) => {
      console.error("Booking WhatsApp notification error:", err);
    });
  };

  const latestCheckoutPayloadRef = useRef<() => ReturnType<typeof buildCheckoutPayload>>(buildCheckoutPayload);
  latestCheckoutPayloadRef.current = buildCheckoutPayload;

  const latestPaymentMethodRef = useRef(paymentMethod);
  latestPaymentMethodRef.current = paymentMethod;

  const handlePayPalCreateOrder = async () => {
    setPaypalError(null);
    if (!selectedPackage || !date) {
      const msg = "Please select a package and date before paying.";
      setPaypalError(msg);
      throw new Error(msg);
    }
    const headers = await getCheckoutRequestHeaders();
    const res = await fetch("/api/paypal/create-order", {
      method: "POST",
      credentials: "same-origin",
      headers,
      body: JSON.stringify(latestCheckoutPayloadRef.current()),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.orderId) {
      const msg = data?.error || "Could not create PayPal order. Please try again.";
      setPaypalError(msg);
      throw new Error(msg);
    }
    return String(data.orderId);
  };

  const handlePayPalApprove = async (data: any) => {
    setPaypalError(null);
    setIsBooking(true);
    try {
      const headers = await getCheckoutRequestHeaders();
      const res = await fetch("/api/paypal/capture-order", {
        method: "POST",
        credentials: "same-origin",
        headers,
        body: JSON.stringify({
          orderId: data?.orderID,
          checkout: latestCheckoutPayloadRef.current(),
        }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result?.booking?.id) {
        throw new Error(result?.error || "PayPal payment verification failed.");
      }
      const finalizedBooking = result.booking as Booking;
      dispatchBookingNotifications(
        finalizedBooking,
        Boolean(result.isUpgrade),
        latestPaymentMethodRef.current
      );
      const tokenQuery = result?.voucherToken
        ? `?token=${encodeURIComponent(String(result.voucherToken))}`
        : "";
      navigate(`/booking-success/${finalizedBooking.id}${tokenQuery}`, {
        state: { booking: finalizedBooking },
      });
    } catch (err: any) {
      console.error("PayPal capture error:", err);
      const msg =
        err?.message || "Payment verification failed. Please contact support if you were charged.";
      setPaypalError(msg);
    } finally {
      setIsBooking(false);
    }
  };

  const handleFinalBooking = async () => {
    if (!selectedPackage || !date) return;
    setBookingError(null);
    setPaypalError(null);
    setIsBooking(true);
    try {
      const headers = await getCheckoutRequestHeaders();
      const res = await fetch("/api/bookings/create", {
        method: "POST",
        credentials: "same-origin",
        headers,
        body: JSON.stringify(buildCheckoutPayload()),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result?.booking?.id) {
        throw new Error(result?.error || "Failed to finalize booking.");
      }

      const finalizedBooking = result.booking as Booking;
      dispatchBookingNotifications(finalizedBooking, Boolean(result.isUpgrade), paymentMethod);
      const tokenQuery = result?.voucherToken
        ? `?token=${encodeURIComponent(String(result.voucherToken))}`
        : "";
      navigate(`/booking-success/${finalizedBooking.id}${tokenQuery}`, {
        state: { booking: finalizedBooking },
      });
    } catch (error: any) {
      console.error("Booking failed", error);
      const errorMessage = error?.message || (typeof error === "string" ? error : "Unknown error");
      setBookingError(errorMessage);
    } finally {
      setIsBooking(false);
    }
  };

  const checkoutSiteName = settings?.siteName || DEFAULT_BRAND_NAME;
  const checkoutPageTitle = formatPageTitle(
    tour?.title ? `Checkout — ${tour.title}` : "Secure Checkout",
    checkoutSiteName,
    settings?.pageTitleFormat
  );
  const checkoutHelmet = (
    <Helmet>
      <title>{checkoutPageTitle}</title>
      <meta property="og:site_name" content={checkoutSiteName} />
    </Helmet>
  );

  if (loading)
    return (
      <div className="flex h-screen items-center justify-center bg-[#FAF7F2]">
        {checkoutHelmet}
        <Loader2 className="h-9 w-9 animate-spin text-[#E85D1A]" />
      </div>
    );
  if (!tour)
    return (
      <div className="min-h-[60vh] flex items-center justify-center bg-[#FAF7F2] p-12 text-center text-[#15231C] font-semibold">
        {checkoutHelmet}
        Tour not found
      </div>
    );

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#15231C] pb-24 md:pb-20">
      {checkoutHelmet}
      {/* Sticky Checkout Step Header */}
      <div className="bg-white/95 backdrop-blur-md border-b border-[#E6DDD0] sticky top-0 md:top-[var(--site-header-height,72px)] z-40">
        <div className="container mx-auto px-4 lg:px-8 h-14 md:h-16 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              if (step === "selection" || (step === "addons" && hasPreselectedOptions)) {
                navigate(-1);
              } else {
                const steps: CheckoutStep[] = ["selection", "addons", "customer", "payment"];
                const prevStep = steps[steps.indexOf(step) - 1];
                if (prevStep) updateStep(prevStep);
              }
            }}
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#15231C] hover:text-[#E85D1A] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span className="h-9 w-9 rounded-[8px] border border-[#E6DDD0] bg-white hover:bg-[#FAF7F2] flex items-center justify-center transition-colors">
              <ArrowLeft className="h-4 w-4" />
            </span>
            <span className="hidden md:inline">
              {step === "addons" && hasPreselectedOptions ? "Back to Tour" : "Back"}
            </span>
          </button>

          <nav aria-label="Checkout progress" className="flex items-center gap-1.5 sm:gap-2.5 overflow-x-auto no-scrollbar py-1">
            {CHECKOUT_STEPS.map((s, i, arr) => {
              const currentIndex = arr.findIndex((item) => item.id === step);
              const isPast = i < currentIndex;
              const isCurrent = i === currentIndex;
              const isClickable = isPast && s.id !== "confirmation";

              return (
                <div key={s.id} className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={!isClickable}
                    onClick={() => {
                      if (isClickable && s.id !== "confirmation") {
                        updateStep(s.id);
                      }
                    }}
                    className={cn(
                      "inline-flex items-center gap-1.5 sm:gap-2 transition-colors whitespace-nowrap",
                      isClickable ? "cursor-pointer hover:opacity-80" : "cursor-default"
                    )}
                  >
                    <span
                      className={cn(
                        "h-6 w-6 rounded-full flex items-center justify-center text-xs font-bold tabular-nums transition-colors shrink-0",
                        isCurrent
                          ? "bg-[#E85D1A] text-white"
                          : isPast
                          ? "bg-[#163326] text-white"
                          : "bg-[#F3EDE2] text-[#6B7871] border border-[#E6DDD0]"
                      )}
                    >
                      {isPast ? <Check className="h-3.5 w-3.5" /> : i + 1}
                    </span>
                    <span
                      className={cn(
                        "text-xs font-semibold transition-colors whitespace-nowrap",
                        isCurrent
                          ? "text-[#15231C]"
                          : isPast
                          ? "text-[#163326]"
                          : "text-[#6B7871]"
                      )}
                    >
                      <span className="hidden lg:inline">{s.label}</span>
                      <span className="lg:hidden">{s.shortLabel}</span>
                    </span>
                  </button>
                  {i < arr.length - 1 && (
                    <div
                      className={cn(
                        "h-px w-3 sm:w-5 transition-colors shrink-0",
                        isPast ? "bg-[#E85D1A]" : "bg-[#E6DDD0]"
                      )}
                    />
                  )}
                </div>
              );
            })}
          </nav>
        </div>
      </div>

      <main className="container mx-auto px-4 lg:px-8 py-6 md:py-10">
        <div className="grid lg:grid-cols-3 gap-8 lg:gap-10 items-start">
          {/* Left Column: Flow */}
          <div className="lg:col-span-2 space-y-8 pb-28 md:pb-0 min-w-0">
            {/* Step 1: Selection (Packages & Add-ons) */}
            {step === "selection" && (
              <div className="space-y-8">
                {/* Date & Travelers - Consolidated Configuration */}
                <section id="selection-header" className="space-y-4">
                  <div>
                    <h2 className="text-2xl sm:text-[28px] font-bold text-[#163326] font-serif tracking-tight">
                      Trip Configuration
                    </h2>
                    <p className="text-sm text-[#5A6760] mt-1">
                      Pick your preferred date and traveler count.
                    </p>
                  </div>
                  {validationErrors.length > 0 && (
                    <div className="rounded-[10px] bg-[#FDF2F2] border border-[#F2D5D3] px-4 py-3 text-sm font-medium text-[#9E3B33] flex items-center gap-2.5">
                      <Info className="h-4 w-4 shrink-0" />
                      <span>{validationErrors[0]}</span>
                    </div>
                  )}
                  <div className="bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden">
                    <div className="p-4 sm:p-5 space-y-5">
                      {/* Date Picker Trigger */}
                      <button
                        type="button"
                        id="date-picker-mobile"
                        onClick={() => setShowDatePicker(!showDatePicker)}
                        className={cn(
                          "w-full flex items-center justify-between p-3.5 rounded-[8px] border transition-colors bg-white cursor-pointer",
                          date ? "border-[#E85D1A] bg-[#FFF4EC]/40" : "border-[#D8CEC0] hover:border-[#E85D1A]"
                        )}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={cn(
                              "h-9 w-9 rounded-[8px] flex items-center justify-center transition-colors",
                              date ? "bg-[#E85D1A] text-white" : "bg-[#F3EDE2] text-[#5A6760]"
                            )}
                          >
                            <Calendar className="h-4 w-4" />
                          </div>
                          <div className="text-left">
                            <p className="text-xs font-medium text-[#5A6760] leading-none mb-1">Travel Date</p>
                            <p className={cn("text-sm font-bold leading-none tabular-nums", date ? "text-[#15231C]" : "text-[#6B7871]")}>
                              {date ? new Date(date).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" }) : "Select Date"}
                            </p>
                          </div>
                        </div>
                        <ChevronDown className={cn("h-4 w-4 transition-transform text-[#5A6760]", showDatePicker && "rotate-180")} />
                      </button>

                      <AnimatePresence>
                        {showDatePicker && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: "auto" }}
                            exit={{ opacity: 0, height: 0 }}
                            className="overflow-hidden"
                          >
                            <div className="pt-2 pb-3 px-1">
                              <div className="flex items-center justify-between mb-3">
                                <h3 className="font-bold text-[#15231C] text-sm">
                                  {currentMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
                                </h3>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1))}
                                    className="h-8 w-8 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] hover:bg-[#F3EDE2] flex items-center justify-center transition-colors cursor-pointer"
                                  >
                                    <ChevronLeft className="h-4 w-4 text-[#15231C]" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1))}
                                    className="h-8 w-8 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] hover:bg-[#F3EDE2] flex items-center justify-center transition-colors cursor-pointer"
                                  >
                                    <ChevronRight className="h-4 w-4 text-[#15231C]" />
                                  </button>
                                </div>
                              </div>
                              <div className="grid grid-cols-7 gap-1">
                                {["S", "M", "T", "W", "T", "F", "S"].map((day, idx) => (
                                  <div key={`${day}-${idx}`} className="text-[11px] font-semibold text-[#6B7871] text-center py-1">
                                    {day}
                                  </div>
                                ))}
                                {(() => {
                                  const year = currentMonth.getFullYear();
                                  const month = currentMonth.getMonth();
                                  const firstDay = new Date(year, month, 1).getDay();
                                  const daysInMonth = new Date(year, month + 1, 0).getDate();
                                  const today = new Date();
                                  today.setHours(0, 0, 0, 0);
                                  const cells = [];
                                  for (let i = 0; i < firstDay; i++) cells.push(<div key={`empty-${i}`} />);
                                  for (let d = 1; d <= daysInMonth; d++) {
                                    const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
                                    const isPast = new Date(year, month, d) < today;
                                    cells.push(
                                      <button
                                        key={d}
                                        type="button"
                                        disabled={isPast}
                                        onClick={() => {
                                          setDate(dateStr);
                                          setShowDatePicker(false);
                                        }}
                                        className={cn(
                                          "aspect-square rounded-[8px] flex items-center justify-center text-xs font-semibold tabular-nums transition-colors cursor-pointer",
                                          date === dateStr
                                            ? "bg-[#E85D1A] text-white"
                                            : isPast
                                            ? "text-[#B5BEB8] line-through opacity-50 cursor-not-allowed"
                                            : "text-[#15231C] bg-[#FAF7F2] border border-[#E6DDD0] hover:border-[#E85D1A] hover:bg-[#FFF4EC]"
                                        )}
                                      >
                                        {d}
                                      </button>
                                    );
                                  }
                                  return cells;
                                })()}
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>

                      {/* Booking Model Switcher (when selected package supports both models) */}
                      {selectedPackageModel === "both" && (
                        <div className="space-y-2">
                          <p className="text-xs font-semibold text-[#5A6760]">Booking Model</p>
                          <div className="inline-flex w-full sm:w-auto rounded-[8px] bg-[#F3EDE2] p-1 border border-[#E6DDD0]">
                            <button
                              type="button"
                              onClick={() => setActiveBookingModel("tiered")}
                              className={cn(
                                "flex-1 sm:flex-none px-4 py-2 rounded-[6px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer",
                                activeBookingModel === "tiered"
                                  ? "bg-white text-[#15231C]"
                                  : "text-[#5A6760] hover:text-[#15231C]"
                              )}
                            >
                              Group Tiered
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveBookingModel("single_tandem");
                                if (singleCount === 0 && tandemCount === 0) {
                                  if (singleTandemConfig.singleEnabled) setSingleCount(1);
                                  else if (singleTandemConfig.tandemEnabled) setTandemCount(1);
                                }
                              }}
                              className={cn(
                                "flex-1 sm:flex-none px-4 py-2 rounded-[6px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer",
                                activeBookingModel === "single_tandem"
                                  ? "bg-white text-[#15231C]"
                                  : "text-[#5A6760] hover:text-[#15231C]"
                              )}
                            >
                              Tandem with Tier Price
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Travelers / Units Selection */}
                      {activeBookingModel === "single_tandem" ? (
                        <div id="traveler-selection-mobile" className="space-y-3">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                            {singleTandemConfig.singleEnabled && (
                              <div
                                className={cn(
                                  "flex items-center justify-between p-4 rounded-[8px] border transition-colors",
                                  singleCount > 0 ? "border-[#E85D1A] bg-[#FFF4EC]/40" : "border-[#E6DDD0] bg-[#FAF7F2]"
                                )}
                              >
                                <div className="min-w-0 pr-3">
                                  <p className="text-sm font-bold text-[#15231C] leading-snug">
                                    {singleTandemConfig.singleLabel}
                                  </p>
                                  <p className="text-xs text-[#5A6760]">1 person per ride</p>
                                  <p className="text-sm font-bold text-[#E85D1A] mt-1 tabular-nums">
                                    <FormattedPrice amount={singleTandemCalc.appliedSingleRate} />
                                    <span className="text-xs font-medium text-[#5A6760] ml-1">/ person</span>
                                  </p>
                                </div>
                                <div className="flex items-center gap-2.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => setSingleCount(Math.max(0, singleCount - 1))}
                                    className="h-9 w-9 rounded-[8px] border border-[#D8CEC0] bg-white hover:border-[#E85D1A] hover:text-[#E85D1A] text-[#15231C] flex items-center justify-center transition-colors cursor-pointer"
                                  >
                                    <Minus className="h-3.5 w-3.5" />
                                  </button>
                                  <span className="text-sm font-bold text-[#15231C] w-5 text-center tabular-nums">{singleCount}</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (singleCount >= (singleTandemConfig.singleMaxQty || 30)) return;
                                      if (spotsLeft !== null && effectiveTotalTravelers + 1 > spotsLeft) {
                                        setValidationErrors([`Only ${spotsLeft} spots available.`]);
                                        return;
                                      }
                                      setValidationErrors([]);
                                      setSingleCount(singleCount + 1);
                                    }}
                                    className={cn(
                                      "h-9 w-9 rounded-[8px] bg-[#E85D1A] hover:bg-[#D14E10] text-white flex items-center justify-center transition-colors cursor-pointer",
                                      (singleCount >= (singleTandemConfig.singleMaxQty || 30) || (spotsLeft !== null && effectiveTotalTravelers + 1 > spotsLeft)) && "opacity-45"
                                    )}
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            )}

                            {singleTandemConfig.tandemEnabled && (
                              <div
                                className={cn(
                                  "flex items-center justify-between p-4 rounded-[8px] border transition-colors",
                                  tandemCount > 0 ? "border-[#E85D1A] bg-[#FFF4EC]/40" : "border-[#E6DDD0] bg-[#FAF7F2]"
                                )}
                              >
                                <div className="min-w-0 pr-3">
                                  <p className="text-sm font-bold text-[#15231C] leading-snug">
                                    {singleTandemConfig.tandemLabel}
                                  </p>
                                  <p className="text-xs text-[#5A6760]">2 persons per ride</p>
                                  <p className="text-sm font-bold text-[#E85D1A] mt-1 tabular-nums">
                                    <FormattedPrice amount={singleTandemCalc.appliedTandemRate} />
                                    <span className="text-xs font-medium text-[#5A6760] ml-1">/ person</span>
                                  </p>
                                </div>
                                <div className="flex items-center gap-2.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => setTandemCount(Math.max(0, tandemCount - 1))}
                                    className="h-9 w-9 rounded-[8px] border border-[#D8CEC0] bg-white hover:border-[#E85D1A] hover:text-[#E85D1A] text-[#15231C] flex items-center justify-center transition-colors cursor-pointer"
                                  >
                                    <Minus className="h-3.5 w-3.5" />
                                  </button>
                                  <span className="text-sm font-bold text-[#15231C] w-5 text-center tabular-nums">{tandemCount}</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (tandemCount >= (singleTandemConfig.tandemMaxQty || 30)) return;
                                      if (spotsLeft !== null && effectiveTotalTravelers + 2 > spotsLeft) {
                                        setValidationErrors([`Only ${spotsLeft} spots available (Tandem requires 2 spots).`]);
                                        return;
                                      }
                                      setValidationErrors([]);
                                      setTandemCount(tandemCount + 1);
                                    }}
                                    className={cn(
                                      "h-9 w-9 rounded-[8px] bg-[#E85D1A] hover:bg-[#D14E10] text-white flex items-center justify-center transition-colors cursor-pointer",
                                      (tandemCount >= (singleTandemConfig.tandemMaxQty || 30) || (spotsLeft !== null && effectiveTotalTravelers + 2 > spotsLeft)) && "opacity-45"
                                    )}
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                          <div className="flex items-center justify-between text-xs font-medium text-[#5A6760] px-1 tabular-nums">
                            <span>
                              {singleTandemCalc.totalUnits > 0
                                ? `${formatRideOptionsSummary(
                                    singleTandemCalc.singleCount,
                                    singleTandemCalc.tandemCount,
                                    singleTandemConfig.singleLabel,
                                    singleTandemConfig.tandemLabel
                                  )}${singleTandemCalc.matchedTierLabel ? ` · Tier ${singleTandemCalc.matchedTierLabel} pax` : ""}`
                                : "Select at least 1 ride"}
                            </span>
                            <span className="font-bold text-[#15231C]">
                              {effectiveTotalTravelers} {effectiveTotalTravelers === 1 ? "person" : "persons"} total
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div id="traveler-selection-mobile" className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                          {/* Adults */}
                          <div className="flex items-center justify-between p-4 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]">
                            <div>
                              <p className="text-sm font-bold text-[#15231C]">Adults</p>
                              <p className="text-xs text-[#5A6760]">Age 12+</p>
                            </div>
                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => setAdults(Math.max(1, adults - 1))}
                                className="h-9 w-9 rounded-[8px] border border-[#D8CEC0] bg-white hover:border-[#E85D1A] hover:text-[#E85D1A] text-[#15231C] flex items-center justify-center transition-colors cursor-pointer"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="text-sm font-bold text-[#15231C] w-5 text-center tabular-nums">{adults}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  if (spotsLeft !== null && adults + children + 1 > spotsLeft) {
                                    setValidationErrors([`Only ${spotsLeft} spots available.`]);
                                    return;
                                  }
                                  setValidationErrors([]);
                                  setAdults(adults + 1);
                                }}
                                className={cn(
                                  "h-9 w-9 rounded-[8px] bg-[#E85D1A] hover:bg-[#D14E10] text-white flex items-center justify-center transition-colors cursor-pointer",
                                  spotsLeft !== null && adults + children + 1 > spotsLeft && "opacity-45"
                                )}
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Children */}
                          <div className="flex items-center justify-between p-4 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2]">
                            <div>
                              <p className="text-sm font-bold text-[#15231C]">Children</p>
                              <p className="text-xs text-[#5A6760]">Age 3–11</p>
                            </div>
                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => setChildren(Math.max(0, children - 1))}
                                className="h-9 w-9 rounded-[8px] border border-[#D8CEC0] bg-white hover:border-[#E85D1A] hover:text-[#E85D1A] text-[#15231C] flex items-center justify-center transition-colors cursor-pointer"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="text-sm font-bold text-[#15231C] w-5 text-center tabular-nums">{children}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  if (spotsLeft !== null && adults + children + 1 > spotsLeft) {
                                    setValidationErrors([`Only ${spotsLeft} spots available.`]);
                                    return;
                                  }
                                  setValidationErrors([]);
                                  setChildren(children + 1);
                                }}
                                className={cn(
                                  "h-9 w-9 rounded-[8px] bg-[#E85D1A] hover:bg-[#D14E10] text-white flex items-center justify-center transition-colors cursor-pointer",
                                  spotsLeft !== null && adults + children + 1 > spotsLeft && "opacity-45"
                                )}
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Capacity Indicator (Integrated) */}
                    {date && spotsLeft !== null && (
                      <div
                        className={cn(
                          "px-4 py-2.5 text-xs font-semibold text-center border-t border-[#E6DDD0] tabular-nums",
                          isSoldOut
                            ? "bg-[#FDF2F2] text-[#9E3B33]"
                            : isLowCapacity
                            ? "bg-[#FBF3E8] text-[#B86B1E]"
                            : "bg-[#FFF4EC] text-[#E85D1A]"
                        )}
                      >
                        {isSoldOut
                          ? "Sold Out for this date"
                          : isLowCapacity
                          ? `Limited availability · Only ${spotsLeft} spots left`
                          : `${spotsLeft} spots available for this date`}
                      </div>
                    )}
                  </div>
                </section>


                {/* Package Selection */}
                <section id="package-selection" className="space-y-4">
                  <div>
                    <h2 className="text-xl sm:text-2xl font-bold text-[#163326] font-serif tracking-tight">
                      Select Your Package
                    </h2>
                    <p className="text-sm text-[#5A6760] mt-0.5">
                      Choose the option tailored for your trip.
                    </p>
                  </div>

                  <div className="space-y-3.5">
                    {tour.packages.map((pkg, idx) => {
                      const isSelected = selectedPackage?.name === pkg.name;
                      const isExpanded = expandedPackage === pkg.name;
                      const price = calculatePackagePrice(pkg);

                      return (
                        <div
                          key={idx}
                          onClick={() => {
                            setSelectedPackage(pkg);
                            setExpandedPackage(pkg.name);
                          }}
                          className={cn(
                            "border rounded-[10px] transition-colors overflow-hidden bg-white cursor-pointer",
                            isSelected
                              ? "border-[#E85D1A]"
                              : "border-[#E6DDD0] hover:border-[#D8CEC0]"
                          )}
                        >
                          <div className="flex flex-col md:flex-row divide-y md:divide-y-0 md:divide-x divide-[#E6DDD0]">
                            {/* Left Column: Details & Specific Highlight features */}
                            <div className="flex-1 md:w-2/3 p-4 sm:p-5 flex flex-col gap-3 text-left">
                              <div className="flex items-start gap-3.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedPackage(pkg);
                                    setExpandedPackage(pkg.name);
                                  }}
                                  className="mt-0.5 flex items-center justify-center shrink-0 cursor-pointer focus:outline-none"
                                >
                                  <div
                                    className={cn(
                                      "h-5 w-5 rounded-full border-2 flex items-center justify-center transition-colors",
                                      isSelected
                                        ? "border-[#E85D1A] bg-white"
                                        : "border-[#D8CEC0] bg-white"
                                    )}
                                  >
                                    {isSelected && (
                                      <div className="h-2.5 w-2.5 rounded-full bg-[#E85D1A]" />
                                    )}
                                  </div>
                                </button>

                                {/* Package Main information */}
                                <div className="flex-1 text-left">
                                  <h3
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedPackage(pkg);
                                      setExpandedPackage(pkg.name);
                                    }}
                                    className="font-extrabold text-slate-900 leading-tight transition-colors cursor-pointer text-base md:text-lg"
                                  >
                                    {pkg.name}
                                  </h3>

                                  {pkg.details && (
                                    <div className="mt-2 text-xs font-semibold text-slate-655 leading-relaxed text-left">
                                      <div className={cn(!showDetailsText[pkg.name] && "line-clamp-2")}>
                                        {pkg.details}
                                      </div>
                                      {pkg.details.length > 100 && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            toggleDetailsText(pkg.name);
                                          }}
                                          className="text-[#E85D1A] hover:text-[#D14E10] font-semibold inline-flex items-center gap-0.5 mt-1 cursor-pointer focus:outline-none"
                                        >
                                          {showDetailsText[pkg.name] ? "Read less" : "Read more"}
                                          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", showDetailsText[pkg.name] && "rotate-180")} />
                                        </button>
                                      )}
                                    </div>
                                  )}

                                  {/* Duration and clean logistics specs strip */}
                                  {(() => {
                                    const pkgInfo = getPackageLogisticsInfo(pkg, tour);
                                    return (
                                      <div className="space-y-1.5 mt-2.5 text-left">
                                        <p className="text-xs font-semibold text-[#163326] leading-snug">
                                          {pkgInfo.summaryParts.join(" · ")}
                                        </p>
                                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#5A6760] font-medium">
                                          <div className="flex items-center gap-1 shrink-0">
                                            <Clock className="h-3.5 w-3.5 text-[#E85D1A]" />
                                            <span>{tour.duration || "Full Day"}</span>
                                          </div>
                                          {pkgInfo.transferMode === "private_transfer" ? (
                                            <div className="flex items-start gap-1.5 min-w-0">
                                              <Car className="h-3.5 w-3.5 text-[#E85D1A] shrink-0 mt-0.5" />
                                              <span className="text-[#5A6760] break-words">
                                                Pickup: <span className="text-[#15231C]">{pkgInfo.pickupCoverage}</span>
                                              </span>
                                            </div>
                                          ) : (
                                            <div className="flex items-start gap-1.5 min-w-0">
                                              <MapPin className="h-3.5 w-3.5 text-[#E85D1A] shrink-0 mt-0.5" />
                                              <span className="text-[#5A6760] break-words">
                                                Meeting point: <span className="text-[#15231C]">{pkgInfo.meetingPointTitle}</span>
                                              </span>
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })()}
                                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mt-2 text-xs text-[#5A6760] font-medium text-left">
                                    {(() => {
                                      const pkgModel = resolvePackageBookingModel(pkg, tour);
                                      if (pkgModel === "single_tandem" || pkgModel === "both") {
                                        const rates = getSingleTandemStartingRates(pkg);
                                        return (
                                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-[#15231C] tabular-nums">
                                            {rates.lowestSingle !== null && (
                                              <span>
                                                <span className="text-[#5A6760]">{rates.config.singleLabel}: </span>
                                                <span className="text-[#E85D1A] font-bold">from <FormattedPrice amount={rates.lowestSingle} /></span>
                                                <span className="text-[#6B7871]">/pax</span>
                                              </span>
                                            )}
                                            {rates.lowestSingle !== null && rates.lowestTandem !== null && (
                                              <span className="text-[#D8CEC0]" aria-hidden="true">·</span>
                                            )}
                                            {rates.lowestTandem !== null && (
                                              <span>
                                                <span className="text-[#5A6760]">{rates.config.tandemLabel}: </span>
                                                <span className="text-[#E85D1A] font-bold">from <FormattedPrice amount={rates.lowestTandem} /></span>
                                                <span className="text-[#6B7871]">/pax</span>
                                              </span>
                                            )}
                                          </div>
                                        );
                                      }
                                      const minRequired = pkg.tiers && pkg.tiers.length > 0 ? Math.min(...pkg.tiers.map(t => t.minParticipants)) : 1;
                                      if (minRequired > 1) {
                                        return (
                                          <span className="inline-flex items-center gap-1 shrink-0 text-[#9E3B33] font-semibold">
                                            <Users className="h-3.5 w-3.5 shrink-0" />
                                            <span>Min {minRequired} travelers</span>
                                          </span>
                                        );
                                      }
                                      return null;
                                    })()}
                                  </div>
                                </div>
                              </div>
                            </div>

                            {/* Right Column: Pricing Area */}
                            <div className="md:w-1/3 p-4 sm:p-5 flex flex-col justify-center items-stretch md:items-end md:text-right bg-[#FAF7F2]/60">
                              <div className="flex justify-between md:flex-col items-baseline md:items-end tabular-nums">
                                <p className="text-xl font-bold text-[#15231C] tracking-tight leading-none">
                                  <FormattedPrice amount={price || (getLowestAdultPrice(pkg) * (adults || 1))} />
                                </p>
                                <span className="text-xs text-[#6B7871] font-medium mt-1">total estimate</span>
                              </div>
                            </div>
                          </div>

                          <AnimatePresence>
                            {isSelected && (
                              <motion.div
                                onClick={(e) => e.stopPropagation()}
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: "auto", opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                className="overflow-hidden border-t border-[#E6DDD0] bg-[#FAF7F2]/50"
                              >
                                <div className="p-4 sm:p-5 space-y-5 text-left">
                                  {/* Minimum participants restriction warning */}
                                  {(() => {
                                    const pkgModel = resolvePackageBookingModel(pkg, tour);
                                    if (pkgModel === "single_tandem" || (pkgModel === "both" && activeBookingModel === "single_tandem")) {
                                      return null;
                                    }
                                    const minRequired = pkg.tiers && pkg.tiers.length > 0 ? Math.min(...pkg.tiers.map(t => t.minParticipants)) : 1;
                                    const totalPax = adults + children;
                                    if (totalPax < minRequired) {
                                      return (
                                        <div className="bg-[#FDF2F2] border border-[#F2D5D3] rounded-[8px] p-4 text-left">
                                          <div className="flex items-start gap-2.5">
                                            <Info className="h-4 w-4 text-[#9E3B33] shrink-0 mt-0.5" />
                                            <div>
                                              <p className="text-xs font-bold text-[#9E3B33]">Fewer than minimum travelers</p>
                                              <p className="text-xs text-[#9E3B33]/90 mt-1 leading-relaxed">
                                                This package requires at least <span className="font-bold">{minRequired} travelers</span>. Your current selection is <span className="font-bold">{totalPax}</span>.
                                              </p>
                                            </div>
                                          </div>
                                        </div>
                                      );
                                    }
                                    return null;
                                  })()}

                                  {/* Preferred Departure time slots */}
                                  {effectiveTimeSlots.length > 0 && (
                                    <div id="time-selection" className="space-y-2 text-left">
                                      <p className="text-xs font-semibold text-[#5A6760]">Choose preferred start time</p>
                                      <div className="flex flex-wrap gap-2">
                                        {effectiveTimeSlots.map(time => (
                                          <button
                                            key={time}
                                            type="button"
                                            onClick={() => setSelectedTime(time)}
                                            className={cn(
                                              "px-3.5 py-2 text-xs font-semibold rounded-[8px] border transition-colors cursor-pointer tabular-nums",
                                              selectedTime === time
                                                ? "bg-[#E85D1A] border-[#E85D1A] text-white"
                                                : "bg-white border-[#D8CEC0] text-[#15231C] hover:border-[#E85D1A] hover:text-[#E85D1A]"
                                            )}
                                          >
                                            {time}
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                  )}

                                  {/* Trust guarantee highlight */}
                                  <div className="bg-white border border-[#E6DDD0] rounded-[8px] p-3.5 text-left">
                                    <div className="flex items-start gap-2.5 text-xs text-[#5A6760]">
                                      <Check className="h-4 w-4 text-[#E85D1A] shrink-0 mt-0.5" />
                                      <span>
                                        <strong className="font-semibold text-[#15231C]">Free cancellation</strong> before {selectedTime || "7:00 AM"} on {date ? new Date(new Date(date).getTime() - 24 * 60 * 60 * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "tomorrow"} (local time)
                                      </span>
                                    </div>
                                  </div>

                                  {/* Pricing Info Section */}
                                  {(() => {
                                    const pkgModel = resolvePackageBookingModel(pkg, tour);
                                    const showSingleTandemRates =
                                      pkgModel === "single_tandem" ||
                                      (pkgModel === "both" && activeBookingModel === "single_tandem");
                                    if (showSingleTandemRates) {
                                      return (
                                        <div className="space-y-2">
                                          <div className="flex items-center justify-between text-left">
                                            <h4 className="text-xs font-bold text-[#15231C]">
                                              Price per person (Single &amp; Tandem)
                                            </h4>
                                            <span className="text-xs font-semibold text-[#E85D1A] tabular-nums">
                                              {effectiveTotalTravelers} {effectiveTotalTravelers === 1 ? "person" : "persons"}
                                              {singleTandemCalc.matchedTierLabel ? ` · Tier ${singleTandemCalc.matchedTierLabel}` : ""}
                                            </span>
                                          </div>
                                          <SingleTandemPriceTable
                                            config={pkg.singleTandem}
                                            activeTierIndex={singleTandemCalc.matchedTierIndex}
                                            compact
                                          />
                                        </div>
                                      );
                                    }
                                    if (!pkg.tiers || pkg.tiers.length === 0) return null;
                                    return (
                                      <div className="space-y-2">
                                        <div className="flex items-center justify-between text-left">
                                          <h4 className="text-xs font-bold text-[#15231C]">Group Rates</h4>
                                          <span className="text-xs font-semibold text-[#E85D1A] tabular-nums">
                                            Active: {adults} pax
                                          </span>
                                        </div>
                                         
                                         <div className="w-full">
                                            <div className="bg-[#FAF7F2] rounded-[8px] border border-[#E6DDD0] overflow-hidden divide-y divide-[#E6DDD0]">
                                               {pkg.tiers.map((tier, tIdx) => {
                                                  const count = adults;
                                                  const isActive = count >= tier.minParticipants && count <= tier.maxParticipants;
                                                  return (
                                                     <div 
                                                        key={tIdx} 
                                                        className={cn(
                                                           "flex items-center justify-between px-3 py-2 text-xs transition-colors",
                                                           isActive 
                                                             ? "bg-[#FFF4EC] text-[#15231C] font-medium" 
                                                             : "text-[#5A6760] hover:bg-[#F3EDE2]/50"
                                                        )}
                                                     >
                                                        <div className="flex items-center gap-2">
                                                           <span className={cn("text-xs font-semibold", isActive ? "text-[#E85D1A]" : "text-[#15231C]")}>
                                                              {tier.maxParticipants >= 99 
                                                                 ? `${tier.minParticipants}+ people` 
                                                                 : tier.minParticipants === tier.maxParticipants 
                                                                   ? `${tier.minParticipants} person`
                                                                   : `${tier.minParticipants}-${tier.maxParticipants} people`
                                                              }
                                                           </span>
                                                           {isActive && (
                                                              <span className="text-[11px] font-semibold text-[#E85D1A]">
                                                                 · Active
                                                              </span>
                                                           )}
                                                        </div>
                                                        
                                                        <div className="flex items-center gap-4 text-[#5A6760] tabular-nums">
                                                           <div className="flex items-center gap-1">
                                                              <span className="text-[11px] text-[#6B7871]">Adult:</span>
                                                              <span className={cn("font-semibold text-xs", isActive ? "text-[#E85D1A]" : "text-[#15231C]")}>
                                                                 <FormattedPrice amount={tier.adultPrice} />
                                                              </span>
                                                           </div>
                                                           <div className="flex items-center gap-1">
                                                              <span className="text-[11px] text-[#6B7871]">Child:</span>
                                                              <span className={cn("font-semibold text-xs", isActive ? "text-[#E85D1A]" : "text-[#5A6760]")}>
                                                                 <FormattedPrice amount={tier.childPrice} />
                                                              </span>
                                                           </div>
                                                        </div>
                                                     </div>
                                                  );
                                               })}
                                            </div>
                                         </div>
                                      </div>
                                    );
                                  })()}

                                  {/* Inclusions and Exclusions split layout */}
                                  <div className="grid md:grid-cols-2 gap-6 pt-4 border-t border-[#E6DDD0]">
                                    {pkg.inclusions && pkg.inclusions.filter(Boolean).length > 0 && (
                                      <div className="space-y-2.5 text-left">
                                        <h4 className="text-xs font-semibold text-[#163326] flex items-center gap-2">
                                          <Check className="h-3.5 w-3.5 text-[#E85D1A]" />
                                          What&apos;s Included
                                        </h4>
                                        <ul className="space-y-1.5">
                                          {pkg.inclusions.filter(Boolean).map((inc, i) => (
                                            <li key={i} className="text-xs text-[#5A6760] flex items-start gap-2">
                                              <span className="h-1.5 w-1.5 rounded-full bg-[#E85D1A] mt-1.5 shrink-0" />
                                              <span className="leading-relaxed">{inc}</span>
                                            </li>
                                          ))}
                                        </ul>
                                      </div>
                                    )}

                                    {pkg.exclusions && pkg.exclusions.filter(Boolean).length > 0 && (
                                      <div className="space-y-2.5 text-left">
                                        <h4 className="text-xs font-semibold text-rose-700 flex items-center gap-2">
                                          <Plus className="rotate-45 h-3.5 w-3.5 text-rose-600" />
                                          What&apos;s Excluded
                                        </h4>
                                        <ul className="space-y-1.5">
                                          {pkg.exclusions.filter(Boolean).map((exc, i) => (
                                            <li key={i} className="text-xs text-[#6B7871] flex items-start gap-2">
                                              <span className="h-1.5 w-1.5 rounded-full bg-rose-300 mt-1.5 shrink-0" />
                                              <span className="leading-relaxed line-through decoration-[#D8CEC0]">{exc}</span>
                                            </li>
                                          ))}
                                        </ul>
                                      </div>
                                    )}
                                  </div>

                                  {/* Special Booking Rate label section */}
                                  <div className="pt-5 border-t border-slate-100 flex flex-col sm:flex-row gap-4 items-center justify-between">
                                    <div className="text-left w-full">
                                      <span className="text-[10px] font-black text-rose-600 uppercase tracking-widest block">Special Booking Rate</span>
                                      <div className="flex items-baseline gap-2">
                                        <span className="text-2xl font-black text-slate-900 tracking-tight font-display">
                                          <FormattedPrice amount={price} />
                                        </span>
                                        <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">all inclusive group pricing</span>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <div className="pt-4 hidden md:flex flex-col items-end gap-3">
                  {spotsLeft !== null && effectiveTotalTravelers > spotsLeft && (
                    <div className="flex items-center gap-2 text-[#9E3B33] bg-[#FDF2F2] px-4 py-2 rounded-[8px] border border-[#F2D5D3] text-xs font-semibold">
                      <Info className="h-4 w-4" />
                      <span>Capacity exceeded: Only {spotsLeft} spots remaining</span>
                    </div>
                  )}
                  {isUnderMinParticipants && (
                    <div className="flex items-center gap-2 text-[#9E3B33] bg-[#FDF2F2] px-4 py-2 rounded-[8px] border border-[#F2D5D3] text-xs font-semibold">
                      <Info className="h-4 w-4" />
                      <span>Fewer than minimum participants required for selected package</span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => updateStep("addons")}
                    disabled={isSoldOut || (spotsLeft !== null && effectiveTotalTravelers > spotsLeft) || isUnderMinParticipants || effectiveTotalTravelers === 0}
                    className="min-h-[48px] bg-[#E85D1A] hover:bg-[#D14E10] text-white px-8 py-3 rounded-full font-bold text-sm transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSoldOut
                      ? "Sold Out"
                      : spotsLeft !== null && effectiveTotalTravelers > spotsLeft
                      ? "Not Enough Spots"
                      : isUnderMinParticipants
                      ? "Under Min Travelers"
                      : effectiveTotalTravelers === 0
                      ? "Select Rides"
                      : "Continue to Customize"}{" "}
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Step 2: Customize Your Trip (Optional Vehicle Upgrade, Extended Itinerary, Tour Extras) */}
            {step === "addons" && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div>
                    <h2 className="text-2xl sm:text-[28px] font-bold text-[#163326] font-serif tracking-tight">
                      Customize Your Trip
                    </h2>
                    <p className="text-sm text-[#5A6760] mt-1">
                      {hasCustomizationOptions
                        ? "Optional upgrades, extra itinerary stops, and tour extras — skip any you don't need."
                        : "Everything for your selected package is ready. Continue to enter guest info."}
                    </p>
                  </div>
                  {totalCustomizationsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTransport(null);
                        setSelectedExtendedStopIds([]);
                        setSelectedAddOns([]);
                      }}
                      className="self-start sm:self-auto text-xs font-semibold text-[#5A6760] hover:text-[#E85D1A] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Reset selections ({totalCustomizationsCount})
                    </button>
                  )}
                </div>

                {/* Selected Package & Logistics Strip with 1-click Edit */}
                <div className="bg-white rounded-[10px] border border-[#E6DDD0] px-4 py-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs font-medium text-[#6B7871]">Selected package</p>
                    <p className="text-sm sm:text-base font-bold text-[#15231C] leading-snug">
                      {selectedPackage?.name || tour.title}
                    </p>
                    <p className="text-xs font-medium text-[#163326]">
                      {packageLogistics.summaryParts.join(" · ")}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs font-medium text-[#5A6760] tabular-nums pt-0.5">
                      {date && (
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 text-[#E85D1A]" />
                          {new Date(date + "T00:00:00").toLocaleDateString("en-US", {
                            weekday: "short",
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5 text-[#E85D1A]" />
                        {activeBookingModel === "single_tandem"
                          ? `${formatRideOptionsSummary(singleTandemCalc.singleCount, singleTandemCalc.tandemCount, singleTandemConfig.singleLabel, singleTandemConfig.tandemLabel)} · ${effectiveTotalTravelers} ${effectiveTotalTravelers === 1 ? "Traveler" : "Travelers"}`
                          : `${adults + children} ${adults + children === 1 ? "Traveler" : "Travelers"}`}
                      </span>
                      {selectedTime && (
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 text-[#E85D1A]" />
                          {selectedTime}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateStep("selection")}
                    className="shrink-0 self-start sm:self-center text-xs font-semibold text-[#15231C] hover:text-[#E85D1A] border border-[#E6DDD0] hover:border-[#E85D1A] bg-[#FAF7F2] px-4 py-2 rounded-[8px] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Change package
                  </button>
                </div>

                {hasCustomizationOptions ? (
                  <div className="space-y-8">
                    {/* Section A: Optional Vehicle Upgrade */}
                    {availableVehicleUpgrades.length > 0 && (
                      <section id="transport-upgrade-selection" className="space-y-4">
                        <div>
                          <h3 className="text-lg sm:text-xl font-bold text-[#163326] tracking-tight">
                            Upgrade Your Vehicle <span className="text-sm font-normal text-[#6B7871]">(Optional)</span>
                          </h3>
                          <p className="text-xs sm:text-sm text-[#5A6760] mt-0.5">
                            Your package already includes{" "}
                            <span className="font-semibold text-[#15231C]">{packageLogistics.baseVehicleLabel}</span>.
                            Upgrade below for extra space, comfort, or private pickup for your group of{" "}
                            <span className="font-bold text-[#E85D1A] tabular-nums">{effectiveTotalTravelers}</span>.
                          </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                          {/* Default Keep Included Vehicle Card */}
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTransport(null);
                              setValidationErrors([]);
                            }}
                            className={cn(
                              "text-left border rounded-[10px] p-4 transition-colors bg-white cursor-pointer flex flex-col justify-between gap-3",
                              selectedTransport === null
                                ? "border-[#E85D1A] bg-[#FFF4EC]/40 ring-1 ring-[#E85D1A]/20"
                                : "border-[#E6DDD0] hover:border-[#D8CEC0]"
                            )}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div
                                  className={cn(
                                    "h-10 w-10 rounded-[8px] flex items-center justify-center shrink-0 transition-colors",
                                    selectedTransport === null
                                      ? "bg-[#E85D1A] text-white"
                                      : "bg-[#F3EDE2] text-[#5A6760]"
                                  )}
                                >
                                  {packageLogistics.transferMode === "shared_transfer" ? (
                                    <Bus className="h-4 w-4" />
                                  ) : (
                                    <Car className="h-4 w-4" />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <p className="font-bold text-sm text-[#15231C] leading-snug">
                                    Keep Included Vehicle
                                  </p>
                                  <p className="text-xs text-[#5A6760] mt-0.5 truncate">
                                    {packageLogistics.baseVehicleLabel}
                                  </p>
                                </div>
                              </div>
                              <div
                                className={cn(
                                  "h-5 w-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5",
                                  selectedTransport === null
                                    ? "border-[#E85D1A] bg-[#E85D1A] text-white"
                                    : "border-[#D8CEC0] bg-white"
                                )}
                              >
                                {selectedTransport === null && <Check className="h-3 w-3" />}
                              </div>
                            </div>
                            <div className="border-t border-[#EFE8DC] pt-2.5 flex items-center justify-between text-xs">
                              <span className="text-[#6B7871]">Already included in package</span>
                              <span className="font-bold text-[#163326]">$0 · Included</span>
                            </div>
                          </button>

                          {/* Upgrade Fleet Options */}
                          {availableVehicleUpgrades.map((vehicle) => {
                            const isSelected = selectedTransport?.id === vehicle.id;
                            const maxCap = Number(vehicle.maxCapacity) || 0;
                            const isOverCapacity = maxCap > 0 && effectiveTotalTravelers > maxCap;
                            const upgradeTotal = calculateVehicleUpgradeTotal(
                              vehicle,
                              effectiveTotalTravelers
                            );
                            const unitText =
                              vehicle.priceType === "per_person" ? "per person" : "per car";
                            const upgradesSharedToPrivate =
                              packageLogistics.transferMode === "shared_transfer" &&
                              vehicle.upgradesToPrivate !== false;

                            return (
                              <button
                                key={vehicle.id}
                                type="button"
                                disabled={isOverCapacity}
                                onClick={() => {
                                  setSelectedTransport(isSelected ? null : vehicle);
                                  setValidationErrors([]);
                                }}
                                className={cn(
                                  "text-left border rounded-[10px] p-4 transition-colors bg-white flex flex-col justify-between gap-3",
                                  isOverCapacity
                                    ? "opacity-50 cursor-not-allowed border-[#E6DDD0] bg-[#FAF7F2]/60"
                                    : isSelected
                                    ? "border-[#E85D1A] bg-[#FFF4EC]/40 ring-1 ring-[#E85D1A]/20 cursor-pointer"
                                    : "border-[#E6DDD0] hover:border-[#D8CEC0] cursor-pointer"
                                )}
                              >
                                <div className="space-y-2">
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="flex items-center gap-3 min-w-0">
                                      {vehicle.image ? (
                                        <div className="h-10 w-12 rounded-[8px] overflow-hidden border border-[#EFE8DC] shrink-0 bg-[#FAF7F2]">
                                          <SmartImage
                                            src={vehicle.image}
                                            alt={vehicle.name}
                                            aspectRatio="auto"
                                            objectFit="cover"
                                            className="w-full h-full object-cover"
                                          />
                                        </div>
                                      ) : (
                                        <div
                                          className={cn(
                                            "h-10 w-10 rounded-[8px] flex items-center justify-center shrink-0 transition-colors",
                                            isSelected
                                              ? "bg-[#E85D1A] text-white"
                                              : "bg-[#F3EDE2] text-[#E85D1A]"
                                          )}
                                        >
                                          <Car className="h-4 w-4" />
                                        </div>
                                      )}
                                      <div className="min-w-0">
                                        <p className="font-bold text-sm text-[#15231C] leading-snug">
                                          {vehicle.name}
                                        </p>
                                        <p className="text-xs text-[#6B7871] tabular-nums mt-0.5">
                                          {maxCap > 0 ? `Up to ${maxCap} passengers` : "Private vehicle upgrade"}
                                        </p>
                                      </div>
                                    </div>
                                    <div
                                      className={cn(
                                        "h-5 w-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5",
                                        isSelected
                                          ? "border-[#E85D1A] bg-[#E85D1A] text-white"
                                          : "border-[#D8CEC0] bg-white"
                                      )}
                                    >
                                      {isSelected && <Check className="h-3 w-3" />}
                                    </div>
                                  </div>

                                  {vehicle.description && (
                                    <p className="text-xs text-[#5A6760] leading-relaxed">
                                      {vehicle.description}
                                    </p>
                                  )}
                                  {upgradesSharedToPrivate && !isOverCapacity && (
                                    <p className="text-[11px] font-medium text-[#163326]">
                                      Includes direct private hotel/villa pickup
                                    </p>
                                  )}
                                  {isOverCapacity && (
                                    <p className="text-[11px] font-semibold text-[#9E3B33]">
                                      Fits up to {maxCap} guests (your group is {effectiveTotalTravelers})
                                    </p>
                                  )}
                                </div>

                                <div className="border-t border-[#EFE8DC] pt-2.5 flex items-center justify-between text-xs tabular-nums">
                                  <span className="text-[#6B7871]">
                                    +<FormattedPrice amount={vehicle.price} /> / {unitText}
                                  </span>
                                  <span className="font-bold text-[#E85D1A]">
                                    +<FormattedPrice amount={upgradeTotal} />
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </section>
                    )}

                    {/* Divider */}
                    {availableVehicleUpgrades.length > 0 &&
                      (availableExtendedStops.length > 0 || availableAddOns.length > 0) && (
                        <div className="border-t border-[#E6DDD0]" />
                      )}

                    {/* Section B: Extend Your Itinerary (Dedicated Extra Stops) */}
                    {availableExtendedStops.length > 0 && (
                      <section className="space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                          <div>
                            <h3 className="text-lg sm:text-xl font-bold text-[#163326] tracking-tight">
                              Extend Your Itinerary <span className="text-sm font-normal text-[#6B7871]">(Optional)</span>
                            </h3>
                            <p className="text-xs sm:text-sm text-[#5A6760] mt-0.5">
                              Add extra destinations along the route to make the most of your day.
                            </p>
                          </div>
                          {(maxExtendedStops > 0 || selectedExtendedStops.length > 0) && (
                            <span className="text-xs font-semibold text-[#163326] tabular-nums whitespace-nowrap">
                              {maxExtendedStops > 0
                                ? `${selectedExtendedStops.length} of ${maxExtendedStops} extra ${maxExtendedStops === 1 ? "stop" : "stops"} selected`
                                : `${selectedExtendedStops.length} extra ${selectedExtendedStops.length === 1 ? "stop" : "stops"} selected`}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {availableExtendedStops.map((stop) => {
                            const isSelected = selectedExtendedStopIds.includes(stop.id);
                            const atLimit =
                              !isSelected &&
                              maxExtendedStops > 0 &&
                              selectedExtendedStopIds.length >= maxExtendedStops;
                            const stopTotal = calculateExtendedStopTotal(
                              stop,
                              effectiveTotalTravelers
                            );
                            const unitLabel =
                              stop.unit === "per_person" ? "per person" : "per booking";

                            return (
                              <div
                                key={stop.id}
                                onClick={() => {
                                  if (!atLimit) toggleExtendedStop(stop);
                                }}
                                className={cn(
                                  "bg-white rounded-[10px] border transition-colors overflow-hidden flex flex-col justify-between text-left",
                                  atLimit
                                    ? "opacity-55 cursor-not-allowed border-[#E6DDD0]"
                                    : isSelected
                                    ? "border-[#E85D1A] ring-1 ring-[#E85D1A]/20 cursor-pointer"
                                    : "border-[#E6DDD0] hover:border-[#D8CEC0] cursor-pointer"
                                )}
                              >
                                <div>
                                  {stop.image && (
                                    <div className="aspect-[16/9] w-full bg-[#FAF7F2] border-b border-[#EFE8DC] relative overflow-hidden">
                                      <SmartImage
                                        src={stop.image}
                                        alt={stop.title}
                                        aspectRatio="auto"
                                        objectFit="cover"
                                        containerClassName="w-full h-full"
                                        className="w-full h-full object-cover"
                                      />
                                    </div>
                                  )}
                                  <div className="p-4 sm:p-5 space-y-2">
                                    <div className="flex items-start justify-between gap-3">
                                      <div className="min-w-0">
                                        <h4 className="font-bold text-base text-[#15231C] leading-snug">
                                          {stop.title}
                                        </h4>
                                        {stop.extraDuration && (
                                          <p className="text-xs font-medium text-[#6B7871] mt-0.5 inline-flex items-center gap-1">
                                            <Clock className="h-3 w-3 text-[#E85D1A]" />
                                            {stop.extraDuration}
                                          </p>
                                        )}
                                      </div>
                                      <div
                                        className={cn(
                                          "h-5 w-5 rounded-[6px] border-2 flex items-center justify-center shrink-0 mt-0.5 transition-colors",
                                          isSelected
                                            ? "bg-[#E85D1A] border-[#E85D1A] text-white"
                                            : "border-[#D8CEC0] bg-white"
                                        )}
                                      >
                                        {isSelected && <Check className="h-3.5 w-3.5" />}
                                      </div>
                                    </div>

                                    {stop.description && (
                                      <p className="text-xs sm:text-[13px] text-[#5A6760] leading-relaxed">
                                        {stop.description}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                <div
                                  className={cn(
                                    "px-4 sm:px-5 py-3 border-t flex items-center justify-between gap-3 tabular-nums",
                                    isSelected
                                      ? "border-[#F2E5D8] bg-[#FFF4EC]/50"
                                      : "border-[#EFE8DC] bg-[#FAF7F2]/60"
                                  )}
                                >
                                  <div className="text-xs">
                                    <span className="font-bold text-[#E85D1A]">
                                      +<FormattedPrice amount={stop.price} />
                                    </span>
                                    <span className="text-[#6B7871]"> / {unitLabel}</span>
                                  </div>
                                  <span className="text-xs font-bold text-[#15231C]">
                                    {isSelected ? (
                                      <>Added · +<FormattedPrice amount={stopTotal} /></>
                                    ) : atLimit ? (
                                      <span className="text-[#6B7871] font-medium">Max stops reached</span>
                                    ) : (
                                      <span className="text-[#163326]">+ Add stop</span>
                                    )}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    )}

                    {/* Divider */}
                    {availableExtendedStops.length > 0 && availableAddOns.length > 0 && (
                      <div className="border-t border-[#E6DDD0]" />
                    )}

                    {/* Section C: Tour Extras & Bookable Add-Ons */}
                    {availableAddOns.length > 0 && (
                      <section className="space-y-4">
                        <div>
                          <h3 className="text-lg sm:text-xl font-bold text-[#163326] tracking-tight">
                            Tour Extras &amp; Add-Ons <span className="text-sm font-normal text-[#6B7871]">(Optional)</span>
                          </h3>
                          <p className="text-xs sm:text-sm text-[#5A6760] mt-0.5">
                            Add a photographer, lunch, equipment rental, or other optional extras to your booking.
                          </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                          {availableAddOns.map((addon) => {
                            const selectedEntry = selectedAddOns.find((a) => a.id === addon.id);
                            const qty = selectedEntry?.quantity || 0;
                            const isSelected = qty > 0;
                            const unitLabel =
                              addon.unit === "per car"
                                ? "per car"
                                : addon.unit === "per booking"
                                ? "per booking"
                                : addon.unit === "per item"
                                ? "per item"
                                : "per person";
                            const categoryLabel =
                              addon.category && ADDON_CATEGORY_LABELS[addon.category]
                                ? ADDON_CATEGORY_LABELS[addon.category]
                                : null;

                            return (
                              <div
                                key={addon.id}
                                className={cn(
                                  "rounded-[10px] border transition-colors overflow-hidden flex flex-col justify-between bg-white",
                                  isSelected
                                    ? "border-[#E85D1A] ring-1 ring-[#E85D1A]/20"
                                    : "border-[#E6DDD0] hover:border-[#D8CEC0]"
                                )}
                              >
                                <div className="p-3.5 sm:p-4 flex items-start gap-3">
                                  {/* Thumbnail */}
                                  <div className="h-14 w-14 rounded-[8px] bg-[#FAF7F2] border border-[#EFE8DC] overflow-hidden shrink-0">
                                    {addon.image ? (
                                      <SmartImage
                                        src={addon.image}
                                        alt={addon.name}
                                        aspectRatio="auto"
                                        objectFit="cover"
                                        containerClassName="w-full h-full"
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#FAF7F2] to-[#EFE8DC] text-[#E85D1A]/75">
                                        <Sparkles className="h-4 w-4" />
                                      </div>
                                    )}
                                  </div>

                                  {/* Details */}
                                  <div className="min-w-0 flex-1 text-left">
                                    {categoryLabel && (
                                      <p className="text-[11px] font-medium text-[#6B7871]">
                                        {categoryLabel}
                                      </p>
                                    )}
                                    <h4 className="font-bold text-sm text-[#15231C] leading-snug">
                                      {addon.name}
                                    </h4>
                                    <div className="flex items-baseline gap-1 text-xs tabular-nums mt-0.5">
                                      <span className="font-bold text-[#E85D1A]">
                                        <FormattedPrice amount={addon.price} />
                                      </span>
                                      <span className="text-[11px] font-medium text-[#6B7871]">
                                        / {unitLabel}
                                      </span>
                                    </div>
                                    {addon.description && (
                                      <p className="text-xs text-[#5A6760] leading-relaxed mt-1 line-clamp-2">
                                        {addon.description}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                {/* Stepper Footer */}
                                <div
                                  className={cn(
                                    "px-3.5 sm:px-4 py-2.5 border-t flex items-center justify-between gap-2.5",
                                    isSelected
                                      ? "border-[#F2E5D8] bg-[#FFF4EC]/50"
                                      : "border-[#EFE8DC] bg-[#FAF7F2]/60"
                                  )}
                                >
                                  <div className="min-w-0">
                                    {isSelected ? (
                                      <span className="text-xs font-bold text-[#15231C] tabular-nums">
                                        Subtotal: <FormattedPrice amount={addon.price * qty} />
                                      </span>
                                    ) : addon.unit === "per person" && effectiveTotalTravelers > 1 ? (
                                      <button
                                        type="button"
                                        onClick={() => setAddOnQuantity(addon, effectiveTotalTravelers)}
                                        className="text-xs font-semibold text-[#163326] hover:text-[#E85D1A] transition-colors cursor-pointer whitespace-nowrap"
                                      >
                                        Add for all {effectiveTotalTravelers} guests
                                      </button>
                                    ) : (
                                      <span className="text-xs font-medium text-[#6B7871]">
                                        Quantity
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      aria-label={`Decrease quantity for ${addon.name}`}
                                      onClick={() => setAddOnQuantity(addon, qty - 1)}
                                      disabled={qty === 0}
                                      className="h-8 w-8 rounded-[7px] bg-white border border-[#D8CEC0] flex items-center justify-center text-[#15231C] hover:border-[#E85D1A] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                                    >
                                      <Minus className="h-3 w-3" />
                                    </button>
                                    <span className="w-6 text-center text-xs font-bold text-[#15231C] tabular-nums">
                                      {qty}
                                    </span>
                                    <button
                                      type="button"
                                      aria-label={`Increase quantity for ${addon.name}`}
                                      onClick={() => setAddOnQuantity(addon, qty + 1)}
                                      className="h-8 w-8 rounded-[7px] bg-[#163326] hover:bg-[#1E4433] text-white flex items-center justify-center transition-colors cursor-pointer"
                                    >
                                      <Plus className="h-3 w-3" />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    )}
                  </div>
                ) : (
                  <div className="bg-white rounded-[10px] border border-[#E6DDD0] p-8 text-center space-y-2">
                    <p className="text-base font-bold text-[#163326]">
                      No optional upgrades or extras for this package
                    </p>
                    <p className="text-sm text-[#5A6760] max-w-md mx-auto">
                      Everything for your selected package is already included. Continue to enter your guest information.
                    </p>
                  </div>
                )}

                {validationErrors.length > 0 && (
                  <div className="bg-[#FDF2F2] border border-[#F2D5D3] rounded-[10px] px-4 py-3 flex items-center gap-2.5 text-xs font-semibold text-[#9E3B33]">
                    <Info className="h-4 w-4 shrink-0" />
                    <span>{validationErrors[0]}</span>
                  </div>
                )}

                {/* Desktop Step 2 Navigation */}
                <div className="hidden md:flex justify-between items-center pt-2">
                  <button
                    type="button"
                    onClick={() => updateStep("selection")}
                    className="text-[#5A6760] font-semibold text-sm hover:text-[#15231C] transition-colors cursor-pointer"
                  >
                    Back to Package
                  </button>
                  <div className="flex items-center gap-4">
                    {totalCustomizationsCount === 0 && hasCustomizationOptions && (
                      <button
                        type="button"
                        onClick={() => updateStep("customer")}
                        className="text-sm font-semibold text-[#5A6760] hover:text-[#15231C] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Skip extras
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => updateStep("customer")}
                      className="min-h-[48px] bg-[#E85D1A] hover:bg-[#D14E10] text-white px-8 py-3 rounded-full font-bold text-sm transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap"
                    >
                      Continue to Guest Info <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Step 3: Guest Info */}
            {step === "customer" && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-2xl sm:text-[28px] font-bold text-[#163326] font-serif tracking-tight">
                    Guest Info
                  </h2>
                  <p className="text-sm text-[#5A6760] mt-1">
                    {needsPickupAddress
                      ? "Enter lead traveler details and your pickup address so our driver can reach you on time."
                      : "Enter lead traveler details so we can send your confirmation voucher and meeting point details."}
                  </p>
                </div>

                {/* Selected Trip Summary Strip with 1-click Edit */}
                <div className="bg-white rounded-[10px] border border-[#E6DDD0] px-4 py-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                  <div className="space-y-1.5 min-w-0">
                    <p className="text-xs font-medium text-[#6B7871]">Selected option</p>
                    <p className="text-sm sm:text-base font-bold text-[#15231C] leading-snug">
                      {selectedPackage?.name || tour.title}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs font-medium text-[#5A6760] tabular-nums">
                      {date && (
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 text-[#E85D1A]" />
                          {new Date(date + "T00:00:00").toLocaleDateString("en-US", {
                            weekday: "short",
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5 text-[#E85D1A]" />
                        {activeBookingModel === "single_tandem"
                          ? `${formatRideOptionsSummary(singleTandemCalc.singleCount, singleTandemCalc.tandemCount, singleTandemConfig.singleLabel, singleTandemConfig.tandemLabel)} · ${effectiveTotalTravelers} ${effectiveTotalTravelers === 1 ? "Traveler" : "Travelers"}`
                          : `${adults + children} ${adults + children === 1 ? "Traveler" : "Travelers"}`}
                      </span>
                      {selectedTime && (
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 text-[#E85D1A]" />
                          {selectedTime}
                        </span>
                      )}
                      {selectedTransport && (
                        <span className="inline-flex items-center gap-1.5 text-[#163326] font-semibold">
                          <Car className="h-3.5 w-3.5 text-[#E85D1A]" />
                          {selectedTransport.name}
                        </span>
                      )}
                      {selectedExtendedStops.length > 0 && (
                        <span className="inline-flex items-center gap-1.5 text-[#163326] font-semibold">
                          <Compass className="h-3.5 w-3.5 text-[#E85D1A]" />
                          +{selectedExtendedStops.length} extra {selectedExtendedStops.length === 1 ? "stop" : "stops"}
                        </span>
                      )}
                      {selectedAddOns.length > 0 && (
                        <span className="inline-flex items-center gap-1.5 text-[#163326] font-semibold">
                          <Sparkles className="h-3.5 w-3.5 text-[#E85D1A]" />
                          {selectedAddOns.length} {selectedAddOns.length === 1 ? "extra" : "extras"}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                    <button
                      type="button"
                      onClick={() => updateStep("addons")}
                      className="text-xs font-semibold text-[#15231C] hover:text-[#E85D1A] border border-[#E6DDD0] hover:border-[#E85D1A] bg-[#FAF7F2] px-3.5 py-2 rounded-[8px] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Edit extras
                    </button>
                    <button
                      type="button"
                      onClick={() => updateStep("selection")}
                      className="text-xs font-semibold text-[#5A6760] hover:text-[#15231C] border border-[#E6DDD0] bg-white px-3.5 py-2 rounded-[8px] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Edit package
                    </button>
                  </div>
                </div>

                {validationErrors.length > 0 && (
                  <div className="rounded-[10px] bg-[#FDF2F2] border border-[#F2D5D3] px-4 py-3 text-sm font-medium text-[#9E3B33] flex items-center gap-2.5">
                    <Info className="h-4 w-4 shrink-0" />
                    <span>{validationErrors[0]}</span>
                  </div>
                )}

                <div className="bg-white p-5 sm:p-6 rounded-[10px] border border-[#E6DDD0] space-y-5">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#5A6760] block">
                      Full Name <span className="text-[#E85D1A]">*</span>
                    </label>
                    <input
                      required
                      type="text"
                      value={customerData.fullName}
                      onChange={(e) => {
                        setValidationErrors([]);
                        setCustomerData({
                          ...customerData,
                          fullName: e.target.value,
                        });
                      }}
                      placeholder="e.g. John Alexander"
                      className="w-full rounded-[8px] border border-[#D8CEC0] px-3.5 py-3 focus:border-[#E85D1A] focus:outline-none bg-white font-medium text-[#15231C] placeholder:text-[#8E9B94] transition-colors text-sm"
                    />
                  </div>
                  <div className="grid md:grid-cols-2 gap-4 sm:gap-5">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#5A6760] block">
                        Email Address <span className="text-[#E85D1A]">*</span>
                      </label>
                      <input
                        required
                        type="email"
                        value={customerData.email}
                        onChange={(e) => {
                          setValidationErrors([]);
                          setCustomerData({
                            ...customerData,
                            email: e.target.value,
                          });
                        }}
                        placeholder="john@example.com"
                        className="w-full rounded-[8px] border border-[#D8CEC0] px-3.5 py-3 focus:border-[#E85D1A] focus:outline-none bg-white font-medium text-[#15231C] placeholder:text-[#8E9B94] transition-colors text-sm"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#5A6760] block">
                        Nationality <span className="text-[#E85D1A]">*</span>
                      </label>
                      <select
                        required
                        value={customerData.nationality}
                        onChange={(e) => {
                          setValidationErrors([]);
                          setCustomerData({
                            ...customerData,
                            nationality: e.target.value,
                          });
                        }}
                        className="w-full rounded-[8px] border border-[#D8CEC0] px-3.5 py-3 focus:border-[#E85D1A] focus:outline-none bg-white font-medium text-[#15231C] transition-colors text-sm"
                      >
                        <option value="">Select Country</option>
                        {COUNTRIES_WITH_CODES.map((c) => (
                          <option key={c.name} value={c.name}>
                            {c.name} {c.dialCode ? `(${c.dialCode})` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5 md:col-span-2">
                      <label className="text-xs font-semibold text-[#5A6760] block">
                        Phone / WhatsApp Number <span className="text-[#E85D1A]">*</span>
                      </label>
                      <input
                        required
                        type="tel"
                        value={customerData.phone}
                        onChange={(e) => {
                          setValidationErrors([]);
                          setCustomerData({
                            ...customerData,
                            phone: e.target.value,
                          });
                        }}
                        placeholder="e.g. 081238363366"
                        className="w-full rounded-[8px] border border-[#D8CEC0] px-3.5 py-3 focus:border-[#E85D1A] focus:outline-none bg-white font-medium text-[#15231C] placeholder:text-[#8E9B94] transition-colors text-sm tabular-nums"
                      />
                      {customerData.phone && customerData.nationality && (
                        <p className="text-xs text-[#5A6760] pt-0.5 tabular-nums">
                          WhatsApp format:{" "}
                          <span className="font-mono font-semibold text-[#E85D1A]">
                            {getInternationalPhoneNumber(customerData.phone, customerData.nationality)}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Dynamic Pickup Address vs. Confirmed Meeting Point */}
                  <div id="pickup-address-field" className="pt-2 border-t border-[#EFE8DC]">
                    {needsPickupAddress ? (
                      <div className="space-y-2">
                        <label className="text-xs font-semibold text-[#15231C] flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 text-[#E85D1A]" />
                          Hotel, Villa, Guesthouse, or Airport Pickup Address{" "}
                          <span className="text-[#E85D1A]">*</span>
                        </label>
                        <p className="text-xs text-[#5A6760]">
                          {packageLogistics.transferMode === "shared_transfer" && selectedTransport
                            ? `Upgraded to private pickup (${selectedTransport.name}). Enter your Bali hotel, villa, or airport arrival details.`
                            : `Coverage: ${packageLogistics.pickupCoverage}`}
                        </p>
                        <textarea
                          required
                          rows={2}
                          value={customerData.pickupAddress}
                          onChange={(e) => {
                            setValidationErrors([]);
                            setCustomerData({
                              ...customerData,
                              pickupAddress: e.target.value,
                            });
                          }}
                          placeholder="e.g. Ayana Resort Bali, Jl. Karang Mas Sejahtera, Jimbaran (or flight number for airport pickup)"
                          className="w-full rounded-[8px] border border-[#D8CEC0] px-3.5 py-3 focus:border-[#E85D1A] focus:outline-none bg-white font-medium text-[#15231C] placeholder:text-[#8E9B94] transition-colors text-sm"
                        />
                      </div>
                    ) : (
                      <div className="rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] p-4 space-y-2">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <MapPin className="h-4 w-4 text-[#E85D1A] shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#5A6760]">
                                Confirmed Meeting Point · {packageLogistics.transferShortLabel}
                              </p>
                              <p className="text-sm font-bold text-[#15231C] mt-0.5 break-words">
                                {packageLogistics.meetingPointTitle}
                              </p>
                            </div>
                          </div>
                          {packageLogistics.meetingPointMapUrl && (
                            <a
                              href={packageLogistics.meetingPointMapUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-[#E85D1A] hover:underline"
                            >
                              Google Maps <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                        <p className="text-xs text-[#5A6760] pl-6">
                          {packageLogistics.transferMode === "meet_on_location"
                            ? "Please arrive directly at the meeting point 15 minutes before departure. No hotel pickup address is needed."
                            : "Your shared shuttle departs from this meeting point. Full timing details will be on your confirmation voucher."}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#5A6760] block">
                      Special Requirements (Optional)
                    </label>
                    <textarea
                      rows={3}
                      value={customerData.specialRequirements}
                      onChange={(e) =>
                        setCustomerData({
                          ...customerData,
                          specialRequirements: e.target.value,
                        })
                      }
                      placeholder="Allergies, child seats, dietary preferences..."
                      className="w-full rounded-[8px] border border-[#D8CEC0] px-3.5 py-3 focus:border-[#E85D1A] focus:outline-none bg-white font-medium text-[#15231C] placeholder:text-[#8E9B94] transition-colors text-sm"
                    />
                  </div>
                </div>

                <div className="hidden md:flex justify-between items-center pt-2">
                  <button
                    type="button"
                    onClick={() => updateStep("addons")}
                    className="text-[#5A6760] font-semibold text-sm hover:text-[#15231C] transition-colors cursor-pointer"
                  >
                    Back to Customize
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (validateCustomerData()) {
                        updateStep("payment");
                      }
                    }}
                    className="min-h-[48px] bg-[#E85D1A] hover:bg-[#D14E10] text-white px-8 py-3 rounded-full font-bold text-sm transition-colors flex items-center gap-2 cursor-pointer"
                  >
                    Continue to Payment <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Step 3: Payment */}
            {step === "payment" && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-2xl sm:text-[28px] font-bold text-[#163326] font-serif tracking-tight">
                    Secure Payment
                  </h2>
                  <p className="text-sm text-[#5A6760] mt-1">
                    Choose your preferred way to pay securely.
                  </p>
                </div>

                <div className="grid gap-3">
                  {[
                    {
                      id: "paypal",
                      label: "PayPal",
                      icon: Wallet,
                      des: "Fast and secure payment with your PayPal account",
                      enabled: paymentSettings?.isPaypalEnabled ?? true,
                    },
                    {
                      id: "card",
                      label: "Credit Card (by PayPal)",
                      icon: CreditCard,
                      des: "All major cards accepted. Handled securely by PayPal",
                      enabled: paymentSettings?.creditCardEnabled ?? true,
                    },
                    {
                      id: "bank_transfer",
                      label: "Manual Bank Transfer",
                      icon: Banknote,
                      des: "Direct deposit to our merchant account",
                      enabled: paymentSettings?.isBankTransferEnabled ?? true,
                    },
                    {
                      id: "pay_on_arrival",
                      label: "Cash on Arrival",
                      icon: DollarSign,
                      des: "Pay cash on the day of the activity",
                      enabled: paymentSettings?.isPayOnArrivalEnabled ?? true,
                    },
                  ]
                    .filter((m) => m.enabled)
                    .map((method) => {
                      const isActive = paymentMethod === method.id;
                      return (
                        <button
                          key={method.id}
                          type="button"
                          onClick={() => setPaymentMethod(method.id as PaymentMethod)}
                          className={cn(
                            "w-full text-left p-4 sm:p-5 rounded-[10px] border transition-colors cursor-pointer flex items-center justify-between gap-4 bg-white",
                            isActive
                              ? "border-[#E85D1A] bg-[#FFF4EC]/40"
                              : "border-[#E6DDD0] hover:border-[#D8CEC0]"
                          )}
                        >
                          <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
                            <div
                              className={cn(
                                "h-11 w-11 rounded-[8px] flex items-center justify-center shrink-0 transition-colors",
                                isActive
                                  ? "bg-[#E85D1A] text-white"
                                  : "bg-[#F3EDE2] text-[#5A6760]"
                              )}
                            >
                              <method.icon className="h-5 w-5" />
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-sm sm:text-base text-[#15231C] leading-snug">
                                {method.label}
                              </p>
                              <p className="text-xs text-[#5A6760] mt-0.5 leading-relaxed">
                                {method.des}
                              </p>
                            </div>
                          </div>
                          <div
                            className={cn(
                              "h-5 w-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors",
                              isActive
                                ? "bg-[#E85D1A] border-[#E85D1A] text-white"
                                : "border-[#D8CEC0] bg-white"
                            )}
                          >
                            {isActive && <Check className="h-3 w-3" />}
                          </div>
                        </button>
                      );
                    })}
                </div>

                <div className="rounded-[10px] border border-[#E6DDD0] p-4 sm:p-5 bg-white flex items-start gap-3.5">
                  <div className="h-9 w-9 rounded-[8px] bg-[#FFF4EC] flex items-center justify-center text-[#E85D1A] shrink-0">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="font-bold text-[#15231C] text-sm">Guaranteed Security</h4>
                    <p className="text-xs text-[#5A6760] leading-relaxed mt-0.5">
                      Your details and payments are encrypted and protected by international security standards.
                    </p>
                  </div>
                </div>

                {paymentMethod === "pay_on_arrival" && (
                  <div className="bg-white rounded-[10px] p-5 border border-[#E6DDD0] space-y-3">
                    <div className="flex items-center gap-3 text-[#15231C]">
                      <div className="h-10 w-10 rounded-[8px] bg-[#FFF4EC] flex items-center justify-center text-[#E85D1A] shrink-0">
                        <Banknote className="h-5 w-5" />
                      </div>
                      <div>
                        <h4 className="font-bold text-sm text-[#15231C]">Cash on Arrival</h4>
                        <p className="text-xs text-[#5A6760]">Pay directly to our guide or driver</p>
                      </div>
                    </div>
                    <p className="text-xs text-[#5A6760] leading-relaxed">
                      Please prepare the exact amount of{" "}
                      <span className="font-bold text-[#15231C] tabular-nums">{formatPrice(summary.grandTotal)}</span>{" "}
                      in IDR (Indonesian Rupiah) or equivalent USD/AUD. Your booking is confirmed immediately, and you can pay upon arrival.
                    </p>
                  </div>
                )}

                {paymentMethod === "bank_transfer" && paymentSettings && (
                  <div className="bg-white rounded-[10px] p-5 border border-[#E6DDD0] space-y-4">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-[8px] bg-[#F3EDE2] flex items-center justify-center text-[#163326] shrink-0">
                        <Database className="h-5 w-5" />
                      </div>
                      <div>
                        <h4 className="font-bold text-sm text-[#15231C]">Direct Bank Transfer</h4>
                        <p className="text-xs text-[#5A6760]">{settings?.siteName || DEFAULT_BRAND_NAME} Merchant Account</p>
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-4 pt-3 border-t border-[#E6DDD0] tabular-nums">
                      <div className="space-y-0.5">
                        <span className="text-xs text-[#6B7871] block">Bank Name</span>
                        <p className="text-sm font-bold text-[#15231C]">{paymentSettings.bankName || "N/A"}</p>
                      </div>
                      <div className="space-y-0.5">
                        <span className="text-xs text-[#6B7871] block">Account Number</span>
                        <p className="font-mono font-bold text-base text-[#E85D1A]">{paymentSettings.accountNumber || "N/A"}</p>
                      </div>
                      <div className="space-y-0.5">
                        <span className="text-xs text-[#6B7871] block">SWIFT Code</span>
                        <p className="font-mono font-bold text-sm text-[#15231C]">{paymentSettings.swiftCode || "N/A"}</p>
                      </div>
                      <div className="space-y-0.5">
                        <span className="text-xs text-[#6B7871] block">Account Holder</span>
                        <p className="text-sm font-bold text-[#15231C]">{paymentSettings.accountHolder || "N/A"}</p>
                      </div>
                      <div className="space-y-0.5 sm:col-span-2 pt-2 border-t border-[#E6DDD0]">
                        <span className="text-xs text-[#6B7871] block">Amount to Pay</span>
                        <p className="font-bold text-xl text-[#15231C]">
                          <FormattedPrice amount={summary.amountToPay} />
                        </p>
                      </div>
                    </div>

                    {paymentSettings.bankInstructions && (
                      <div className="bg-[#FAF7F2] p-3.5 rounded-[8px] text-xs text-[#5A6760] leading-relaxed border border-[#E6DDD0]">
                        {paymentSettings.bankInstructions}
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-4">
                  <div
                    className="flex items-center gap-3 p-4 bg-white rounded-[10px] border border-[#E6DDD0] cursor-pointer hover:border-[#D8CEC0] transition-colors"
                    onClick={() => setAgreedToTerms(!agreedToTerms)}
                  >
                    <button
                      type="button"
                      aria-label="Agree to Terms and Conditions"
                      className={cn(
                        "h-5 w-5 rounded-[6px] border flex items-center justify-center shrink-0 transition-colors",
                        agreedToTerms ? "bg-[#E85D1A] border-[#E85D1A] text-white" : "border-[#D8CEC0] bg-white"
                      )}
                    >
                      {agreedToTerms && <Check className="h-3.5 w-3.5" />}
                    </button>
                    <p className="text-xs sm:text-sm text-[#5A6760]">
                      By booking this tour you agree to our{" "}
                      <Link
                        to="/terms"
                        onClick={(e) => e.stopPropagation()}
                        className="text-[#E85D1A] font-semibold hover:underline"
                        target="_blank"
                      >
                        Terms and Conditions
                      </Link>
                    </p>
                  </div>

                  {bookingError && (
                    <div
                      role="alert"
                      className="rounded-[10px] border border-rose-200 bg-rose-50 px-4 py-3 text-xs sm:text-sm font-medium text-rose-800 leading-relaxed flex items-start justify-between gap-3"
                    >
                      <span>{bookingError}</span>
                      <button
                        type="button"
                        onClick={() => setBookingError(null)}
                        aria-label="Dismiss error"
                        className="text-rose-500 hover:text-rose-700 font-bold shrink-0 cursor-pointer"
                      >
                        ×
                      </button>
                    </div>
                  )}

                  <div className="hidden md:flex justify-between items-center pt-2">
                    <button
                      type="button"
                      onClick={() => updateStep("customer")}
                      className="text-[#5A6760] font-semibold text-sm hover:text-[#15231C] transition-colors cursor-pointer"
                    >
                      Back to Details
                    </button>
                    {(paymentMethod === "bank_transfer" ||
                      paymentMethod === "pay_on_arrival" ||
                      summary.grandTotal <= 0) && (
                      <button
                        type="button"
                        onClick={() => handleFinalBooking()}
                        disabled={isBooking || !agreedToTerms}
                        className="min-h-[48px] bg-[#E85D1A] hover:bg-[#D14E10] text-white px-9 py-3 rounded-full font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isBooking ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <>
                            Complete Booking <Check className="h-4 w-4" />
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {!(
                    paymentMethod === "bank_transfer" ||
                    paymentMethod === "pay_on_arrival" ||
                    summary.grandTotal <= 0
                  ) && (
                    <div className={cn("w-full relative z-0 min-h-[120px] flex flex-col transition-opacity", !agreedToTerms && "opacity-50 pointer-events-none")}>
                      {!agreedToTerms && (
                        <p className="text-xs font-semibold text-[#B86B1E] mb-3">
                          Please agree to the Terms &amp; Conditions above to continue with PayPal.
                        </p>
                      )}
                      {paypalError && (
                        <div className="mb-3 rounded-[8px] border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 leading-relaxed">
                          {paypalError}
                        </div>
                      )}
                      {paymentSettings && paymentSettings.isPaypalEnabled && (paymentSettings.paypalMode === "live" ? paymentSettings.paypalClientId : (paymentSettings.paypalSandboxClientId || paymentSettings.paypalClientId)) && (
                        <div className="w-full">
                          <PayPalScriptProvider
                            options={{
                              clientId: (paymentSettings.paypalMode === "live"
                                ? paymentSettings.paypalClientId.trim()
                                : (paymentSettings.paypalSandboxClientId?.trim() || paymentSettings.paypalClientId.trim())),
                              currency: "USD",
                              intent: "capture",
                              components: "buttons"
                            }}
                            key={`${paymentSettings.paypalMode || "sandbox"}_${(paymentSettings.paypalMode === "live" ? paymentSettings.paypalClientId : (paymentSettings.paypalSandboxClientId || paymentSettings.paypalClientId)).trim()}`}
                          >
                            <PayPalButtons
                              style={{
                                layout: "vertical",
                                shape: "rect",
                                color: "blue",
                                label: "paypal",
                                height: 50
                              }}
                              forceReRender={[summary.amountToPay, agreedToTerms]}
                              createOrder={handlePayPalCreateOrder}
                              onApprove={handlePayPalApprove}
                              onError={(err: any) => {
                                console.error("PayPal Error:", err);
                                const detail = typeof err?.message === "string" && err.message.trim()
                                  ? err.message
                                  : "PayPal could not initialize this payment. Verify your PayPal REST API Client ID and server secret, or try another payment method.";
                                setPaypalError((prev) => prev || detail);
                              }}
                            />
                          </PayPalScriptProvider>
                        </div>
                      )}
                      {(!paymentSettings || !(paymentSettings.paypalMode === "live" ? paymentSettings.paypalClientId : (paymentSettings.paypalSandboxClientId || paymentSettings.paypalClientId))) && (
                        <div className="text-[#6B7871] text-xs font-medium">
                          PayPal is being configured...
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Checkout Summary Sidebar */}
          <div className="hidden md:block md:col-span-1">
            <div className="sticky top-20 md:top-[calc(var(--site-header-height,72px)+88px)] space-y-5">
              {/* Main Summary Card */}
              <div className="bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden">
                <div className="aspect-video w-full relative overflow-hidden">
                  <SmartImage
                    src={tour.featuredImage || tour.gallery?.[0] || ""}
                    alt={tour.title}
                    aspectRatio="auto"
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
                  <div className="absolute bottom-4 left-4 right-4">
                    <h3 className="text-white font-bold text-base leading-snug">
                      {tour.title}
                    </h3>
                  </div>
                </div>

                <div className="p-5 space-y-5">
                  {/* Availability Indicator */}
                  {spotsLeft !== null && (
                    <div
                      className={cn(
                        "px-3.5 py-2.5 rounded-[8px] border text-xs font-semibold flex items-center gap-2 tabular-nums",
                        isSoldOut || effectiveTotalTravelers > spotsLeft
                          ? "bg-[#FDF2F2] border-[#F2D5D3] text-[#9E3B33]"
                          : isLowCapacity
                          ? "bg-[#FBF3E8] border-[#EAD3B5] text-[#B86B1E]"
                          : "bg-[#FFF4EC] border-[#F2E5D8] text-[#E85D1A]"
                      )}
                    >
                      {isSoldOut ? (
                        <>
                          <Info className="h-3.5 w-3.5 shrink-0" /> Sold out for this date
                        </>
                      ) : effectiveTotalTravelers > spotsLeft ? (
                        <>
                          <Info className="h-3.5 w-3.5 shrink-0" /> Only {spotsLeft} spots available
                        </>
                      ) : (
                        <>
                          <Check className="h-3.5 w-3.5 shrink-0" /> {spotsLeft} spots available
                        </>
                      )}
                    </div>
                  )}

                  {/* Details Strip */}
                  <div className="flex items-center justify-between border-b border-[#E6DDD0] pb-4 gap-3 text-xs tabular-nums">
                    <div className="flex items-center gap-2.5">
                      <Calendar className="h-4 w-4 text-[#E85D1A] shrink-0" />
                      <div>
                        <p className="text-[#6B7871]">Date</p>
                        <p className="font-bold text-[#15231C]">
                          {date ? new Date(date + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—"}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 text-right">
                      <div>
                        <p className="text-[#6B7871]">Travelers</p>
                        <p className="font-bold text-[#15231C]">{effectiveTotalTravelers} total</p>
                      </div>
                      <Users className="h-4 w-4 text-[#E85D1A] shrink-0" />
                    </div>
                  </div>

                  {/* Pricing Breakdown */}
                  <div className="space-y-3.5">
                    <div className="space-y-2.5">
                      <div>
                        <span className="text-xs text-[#6B7871] block">Package</span>
                        <span className="font-bold text-[#15231C] text-sm">{selectedPackage?.name}</span>
                      </div>

                      <div className="space-y-1.5 pt-1 tabular-nums">
                        {activeBookingModel === "single_tandem" ? (
                          <>
                            {singleTandemCalc.singleCount > 0 && (
                              <div className="flex justify-between items-center text-xs text-[#5A6760]">
                                <span>
                                  {singleTandemConfig.singleLabel} ({singleTandemCalc.singlePersons} pax · <FormattedPrice amount={singleTandemCalc.appliedSingleRate} />/pax)
                                </span>
                                <span className="font-semibold text-[#15231C]">
                                  <FormattedPrice amount={singleTandemCalc.singleSubtotal} />
                                </span>
                              </div>
                            )}
                            {singleTandemCalc.tandemCount > 0 && (
                              <div className="flex justify-between items-center text-xs text-[#5A6760]">
                                <span>
                                  {singleTandemConfig.tandemLabel} (x{singleTandemCalc.tandemCount} · {singleTandemCalc.tandemPersons} pax · <FormattedPrice amount={singleTandemCalc.appliedTandemRate} />/pax)
                                </span>
                                <span className="font-semibold text-[#15231C]">
                                  <FormattedPrice amount={singleTandemCalc.tandemSubtotal} />
                                </span>
                              </div>
                            )}
                          </>
                        ) : (
                          <>
                            {adults > 0 && (
                              <div className="flex justify-between items-center text-xs text-[#5A6760]">
                                <span>
                                  Adults (x{adults} · <FormattedPrice amount={applicableTier?.adultPrice || 0} />/pax)
                                </span>
                                <span className="font-semibold text-[#15231C]">
                                  <FormattedPrice amount={(applicableTier?.adultPrice || 0) * adults} />
                                </span>
                              </div>
                            )}
                            {children > 0 && (
                              <div className="flex justify-between items-center text-xs text-[#5A6760]">
                                <span>
                                  Children (x{children} · <FormattedPrice amount={applicableTier?.childPrice || 0} />/child)
                                </span>
                                <span className="font-semibold text-[#15231C]">
                                  <FormattedPrice amount={(applicableTier?.childPrice || 0) * children} />
                                </span>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {selectedPackage && (
                      <div className="pt-2 border-t border-[#EFE8DC] text-xs text-[#5A6760] space-y-1">
                        <p className="font-semibold text-[#163326]">
                          {packageLogistics.summaryParts.join(" · ")}
                        </p>
                        {!selectedTransport && packageLogistics.transferMode !== "meet_on_location" && (
                          <p className="text-[#6B7871]">
                            Included: {packageLogistics.baseVehicleLabel}
                          </p>
                        )}
                      </div>
                    )}

                    {selectedTransport && (
                      <div className="space-y-1.5 pt-3 border-t border-[#E6DDD0]">
                        <p className="text-xs font-semibold text-[#5A6760] flex items-center gap-1.5">
                          <Car className="h-3.5 w-3.5 text-[#E85D1A]" /> Vehicle Upgrade
                        </p>
                        <div className="flex justify-between items-start text-xs tabular-nums gap-2">
                          <div>
                            <p className="font-semibold text-[#15231C]">{selectedTransport.name}</p>
                            <p className="text-[#6B7871]">
                              {selectedTransport.maxCapacity ? `Up to ${selectedTransport.maxCapacity} pax` : "Upgraded vehicle"}
                            </p>
                          </div>
                          <span className="font-bold text-[#15231C] shrink-0">
                            +<FormattedPrice amount={summary.transportTotal} />
                          </span>
                        </div>
                      </div>
                    )}

                    {selectedExtendedStops.length > 0 && (
                      <div className="space-y-1.5 pt-3 border-t border-[#E6DDD0]">
                        <p className="text-xs font-semibold text-[#5A6760] flex items-center gap-1.5">
                          <Compass className="h-3.5 w-3.5 text-[#E85D1A]" /> Extended Itinerary
                        </p>
                        {selectedExtendedStops.map((stop) => (
                          <div key={stop.id} className="flex justify-between items-start text-xs tabular-nums gap-2">
                            <span className="text-[#5A6760]">
                              {stop.title}
                              {stop.extraDuration ? ` (${stop.extraDuration})` : ""}
                            </span>
                            <span className="font-semibold text-[#15231C] shrink-0">
                              +<FormattedPrice amount={stop.subtotal} />
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {selectedAddOns.length > 0 && (
                      <div className="space-y-1.5 pt-3 border-t border-[#E6DDD0]">
                        <p className="text-xs font-semibold text-[#5A6760]">Tour Extras</p>
                        {selectedAddOns.map((a) => (
                          <div key={a.id} className="flex justify-between items-center text-xs tabular-nums gap-2">
                            <span className="text-[#5A6760]">
                              {a.name} ({a.quantity}x)
                            </span>
                            <span className="font-semibold text-[#15231C] shrink-0">
                              <FormattedPrice amount={a.price * a.quantity} />
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Total Bar */}
                  <div className="pt-4 border-t border-[#E6DDD0] space-y-4 tabular-nums">
                    {summary.discount > 0 && (
                      <div className="flex justify-between items-center text-xs text-[#E85D1A] font-semibold">
                        <span>Coupon Discount</span>
                        <span>-<FormattedPrice amount={summary.discount} /></span>
                      </div>
                    )}
                    <div>
                      <div className="flex justify-between items-baseline">
                        <span className="text-sm font-bold text-[#15231C]">
                          {existingBooking ? "Updated Total" : "Total Price"}
                        </span>
                        <span className="text-xs text-[#6B7871]">All taxes included</span>
                      </div>
                      <p className="text-2xl font-bold text-[#15231C] mt-1">
                        <FormattedPrice amount={summary.grandTotal} />
                      </p>
                    </div>

                    {existingBooking && (
                      <div className="space-y-2 bg-[#FAF7F2] p-3.5 rounded-[8px] border border-[#E6DDD0] text-xs">
                        <div className="flex justify-between items-center text-[#5A6760]">
                          <span>Original Price Paid</span>
                          <span className="font-semibold text-[#15231C]"><FormattedPrice amount={summary.amountPaid} /></span>
                        </div>
                        <div className="flex justify-between items-center pt-2 border-t border-[#E6DDD0]">
                          <span className="font-bold text-[#15231C]">Balance to Pay</span>
                          <span className="text-base font-bold text-[#E85D1A]"><FormattedPrice amount={summary.amountToPay} /></span>
                        </div>
                      </div>
                    )}

                    {/* Desktop Coupon Field */}
                    <div className="pt-4 border-t border-[#E6DDD0]">
                      <div className="flex items-center gap-1.5 mb-2.5">
                        <Tag className="h-3.5 w-3.5 text-[#E85D1A]" />
                        <h4 className="text-xs font-semibold text-[#15231C]">Promo or coupon code</h4>
                      </div>

                      {appliedCoupon ? (
                        <div className="flex items-center justify-between bg-[#FFF4EC] px-3 py-2.5 rounded-[8px] border border-[#F2E5D8]">
                          <div className="flex items-center gap-2">
                            <Check className="h-3.5 w-3.5 text-[#E85D1A]" />
                            <span className="text-xs font-semibold text-[#E85D1A]">{appliedCoupon.code} applied</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setAppliedCoupon(null)}
                            className="text-xs font-semibold text-[#5A6760] hover:text-[#15231C] cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      ) : (
                        <div className="flex gap-2">
                          <input
                            type="text"
                            placeholder="Enter code"
                            value={couponInput}
                            onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                            className="flex-1 rounded-[8px] border border-[#D8CEC0] bg-white px-3 py-2.5 focus:border-[#E85D1A] focus:outline-none font-medium text-xs uppercase text-[#15231C]"
                          />
                          <button
                            type="button"
                            onClick={handleApplyCoupon}
                            disabled={isValidatingCoupon || !couponInput}
                            className="bg-[#163326] hover:bg-[#1E4433] text-white px-4 py-2.5 rounded-[8px] font-semibold text-xs transition-colors disabled:opacity-45 cursor-pointer"
                          >
                            {isValidatingCoupon ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Apply"}
                          </button>
                        </div>
                      )}
                      {couponError && (
                        <p className="text-xs text-[#9E3B33] font-medium mt-1.5">{couponError}</p>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Concierge Assistance Card */}
              <div className="bg-[#163326] rounded-[10px] p-5 text-white space-y-2.5">
                <h4 className="font-bold text-sm">Need assistance with your booking?</h4>
                <p className="text-xs text-white/75 leading-relaxed">
                  Our Bali travel specialists are available daily to help with pickup details and custom requests.
                </p>
                <Link
                  to="/contact"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E85D1A] hover:text-white transition-colors pt-1"
                >
                  Contact Support <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Mobile Booking Summary Bottom Sheet */}
      <AnimatePresence>
        {showMobileSummary && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-[2px] md:hidden"
            onClick={() => setShowMobileSummary(false)}
          >
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 30, stiffness: 320 }}
              className="absolute bottom-0 left-0 right-0 bg-white rounded-t-[16px] border-t border-[#E6DDD0] p-5 max-h-[82vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-10 h-1 bg-[#D8CEC0] rounded-full mx-auto mb-4" />
              <div className="flex items-center justify-between pb-4 border-b border-[#E6DDD0]">
                <h3 className="text-lg font-bold text-[#163326] font-serif">Booking Summary</h3>
                <button
                  type="button"
                  onClick={() => setShowMobileSummary(false)}
                  aria-label="Close summary"
                  className="h-9 w-9 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] text-[#15231C] flex items-center justify-center cursor-pointer"
                >
                  <Plus className="h-4 w-4 rotate-45" />
                </button>
              </div>

              <div className="pt-4 space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center gap-3.5">
                    <div className="h-10 w-10 rounded-[8px] bg-[#FFF4EC] flex items-center justify-center shrink-0">
                      <Calendar className="h-4 w-4 text-[#E85D1A]" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs text-[#6B7871]">Selected date</p>
                      <p className="text-sm font-bold text-[#15231C] tabular-nums">
                        {date || "Select a date"}
                        {selectedTime && (
                          <span className="font-semibold text-[#E85D1A] ml-2">· {selectedTime}</span>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3.5">
                    <div className="h-10 w-10 rounded-[8px] bg-[#FFF4EC] flex items-center justify-center shrink-0">
                      <Users className="h-4 w-4 text-[#E85D1A]" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs text-[#6B7871]">Travelers</p>
                      <p className="text-sm font-bold text-[#15231C] tabular-nums">
                        {activeBookingModel === "single_tandem"
                          ? `${formatRideOptionsSummary(singleTandemCalc.singleCount, singleTandemCalc.tandemCount, singleTandemConfig.singleLabel, singleTandemConfig.tandemLabel)} (${effectiveTotalTravelers} pax)`
                          : `${adults} Adults${children > 0 ? `, ${children} Children` : ""}`}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="h-px bg-[#E6DDD0]" />

                <div className="space-y-3">
                  {/* Package Breakdown */}
                  <div className="space-y-2 tabular-nums">
                    {activeBookingModel === "single_tandem" ? (
                      <>
                        {singleTandemCalc.singleCount > 0 && (
                          <div className="flex justify-between items-center text-sm">
                            <span className="text-[#5A6760] font-medium">
                              {singleTandemCalc.singlePersons}x {singleTandemConfig.singleLabel} @ <FormattedPrice amount={singleTandemCalc.appliedSingleRate} />/pax
                            </span>
                            <span className="font-bold text-[#15231C]">
                              <FormattedPrice amount={singleTandemCalc.singleSubtotal} />
                            </span>
                          </div>
                        )}
                        {singleTandemCalc.tandemCount > 0 && (
                          <div className="flex justify-between items-center text-sm">
                            <span className="text-[#5A6760] font-medium">
                              {singleTandemCalc.tandemPersons}x {singleTandemConfig.tandemLabel} @ <FormattedPrice amount={singleTandemCalc.appliedTandemRate} />/pax
                            </span>
                            <span className="font-bold text-[#15231C]">
                              <FormattedPrice amount={singleTandemCalc.tandemSubtotal} />
                            </span>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="flex justify-between items-center text-sm">
                          <span className="text-[#5A6760] font-medium">
                            {adults}x Adults {applicableTier ? <span>@ <FormattedPrice amount={applicableTier.adultPrice} /></span> : ""}
                          </span>
                          <span className="font-bold text-[#15231C]">
                            <FormattedPrice amount={adults * (applicableTier?.adultPrice || 0)} />
                          </span>
                        </div>
                        {children > 0 && (
                          <div className="flex justify-between items-center text-sm">
                            <span className="text-[#5A6760] font-medium">
                              {children}x Children {applicableTier ? <span>@ <FormattedPrice amount={applicableTier.childPrice} /></span> : ""}
                            </span>
                            <span className="font-bold text-[#15231C]">
                              <FormattedPrice amount={children * (applicableTier?.childPrice || 0)} />
                            </span>
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Vehicle Upgrade breakdown */}
                  {selectedTransport && (
                    <div className="pt-2.5 border-t border-[#E6DDD0] flex justify-between items-center text-sm tabular-nums gap-2">
                      <span className="text-[#5A6760] font-medium flex items-center gap-1.5">
                        <Car className="h-4 w-4 text-[#E85D1A]" /> Upgrade: {selectedTransport.name}
                      </span>
                      <span className="font-bold text-[#15231C] shrink-0">
                        +<FormattedPrice amount={summary.transportTotal} />
                      </span>
                    </div>
                  )}

                  {/* Extended Itinerary breakdown */}
                  {selectedExtendedStops.length > 0 && (
                    <div className="space-y-1.5 pt-2.5 border-t border-[#E6DDD0] tabular-nums">
                      {selectedExtendedStops.map((stop) => (
                        <div key={stop.id} className="flex justify-between items-center text-sm gap-2">
                          <span className="text-[#5A6760] font-medium flex items-center gap-1.5">
                            <Compass className="h-3.5 w-3.5 text-[#E85D1A] shrink-0" /> {stop.title}
                          </span>
                          <span className="font-bold text-[#15231C] shrink-0">
                            +<FormattedPrice amount={stop.subtotal} />
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Tour Extras breakdown */}
                  {selectedAddOns.length > 0 && (
                    <div className="space-y-1.5 pt-2.5 border-t border-[#E6DDD0] tabular-nums">
                      {selectedAddOns.map((addon) => (
                        <div key={addon.id} className="flex justify-between items-center text-sm gap-2">
                          <span className="text-[#5A6760] font-medium">
                            {addon.name} ({addon.quantity}x)
                          </span>
                          <span className="font-bold text-[#15231C] shrink-0">
                            <FormattedPrice amount={addon.price * addon.quantity} />
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Coupon Discount */}
                  {summary.discount > 0 && (
                    <div className="flex justify-between items-center text-sm text-[#E85D1A] pt-2.5 border-t border-[#E6DDD0] tabular-nums">
                      <span className="font-semibold flex items-center gap-1.5">
                        <Tag className="h-3.5 w-3.5" /> Coupon {appliedCoupon ? `"${appliedCoupon.code}"` : ""}
                      </span>
                      <span className="font-bold">-<FormattedPrice amount={summary.discount} /></span>
                    </div>
                  )}

                  {/* Coupon Input for Mobile Modal */}
                  {!appliedCoupon && (
                    <div className="pt-3 border-t border-[#E6DDD0]">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="Coupon code"
                          value={couponInput}
                          onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                          className="flex-1 rounded-[8px] border border-[#D8CEC0] bg-white px-3.5 py-2.5 focus:border-[#E85D1A] focus:outline-none font-medium text-sm text-[#15231C] placeholder:text-[#8E9B94]"
                        />
                        <button
                          type="button"
                          onClick={handleApplyCoupon}
                          disabled={isValidatingCoupon || !couponInput}
                          className="bg-[#163326] hover:bg-[#1E4433] text-white px-4 py-2.5 rounded-[8px] font-semibold text-xs transition-colors disabled:opacity-45 cursor-pointer"
                        >
                          {isValidatingCoupon ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Apply"}
                        </button>
                      </div>
                      {couponError && (
                        <p className="text-xs text-[#9E3B33] font-medium mt-1.5">{couponError}</p>
                      )}
                    </div>
                  )}

                  {appliedCoupon && (
                    <div className="flex items-center justify-between bg-[#FFF4EC] px-3.5 py-2.5 rounded-[8px] border border-[#F2E5D8]">
                      <div className="flex items-center gap-2">
                        <Check className="h-3.5 w-3.5 text-[#E85D1A]" />
                        <span className="text-xs font-semibold text-[#E85D1A]">{appliedCoupon.code} applied</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAppliedCoupon(null)}
                        className="text-xs font-semibold text-[#5A6760]"
                      >
                        Remove
                      </button>
                    </div>
                  )}

                  <div className="flex justify-between items-center pt-4 border-t border-[#E6DDD0] tabular-nums">
                    <span className="text-base font-bold text-[#15231C]">Total Price</span>
                    <span className="text-2xl font-bold text-[#15231C]">
                      <FormattedPrice amount={summary.grandTotal} />
                    </span>
                  </div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile Sticky Bottom CTA Bar (matches TourDetail bottom bar) */}
      <div className="fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-md border-t border-[#E6DDD0] px-4 py-3 z-50 md:hidden flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => setShowMobileSummary(true)}
          className="flex flex-col text-left min-w-0 cursor-pointer"
        >
          <span className="text-[11px] font-medium text-[#5A6760] inline-flex items-center gap-1">
            {existingBooking ? "Pay balance" : "View summary"}
            <ChevronDown className="h-3.5 w-3.5 text-[#6B7871]" />
          </span>
          <span className="text-xl font-bold text-[#15231C] tabular-nums">
            <FormattedPrice amount={summary.amountToPay} />
          </span>
        </button>

        <div className="flex flex-col items-end shrink-0">
          {validationErrors.length > 0 && (
            <p className="text-[11px] font-semibold text-[#9E3B33] mb-1 max-w-[190px] truncate">
              {validationErrors[0]}
            </p>
          )}
          {step === "selection" ? (
            <button
              type="button"
              onClick={() => updateStep("addons")}
              disabled={isSoldOut || (spotsLeft !== null && effectiveTotalTravelers > spotsLeft) || isUnderMinParticipants || effectiveTotalTravelers === 0}
              className={cn(
                "min-h-[46px] px-7 py-2.5 rounded-full font-bold text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer",
                date && selectedPackage && effectiveTotalTravelers > 0 && !isUnderMinParticipants
                  ? "bg-[#E85D1A] hover:bg-[#D14E10] text-white"
                  : "bg-[#F3EDE2] text-[#6B7871] border border-[#E6DDD0]"
              )}
            >
              {isSoldOut
                ? "Sold out"
                : spotsLeft !== null && effectiveTotalTravelers > spotsLeft
                ? "No spots"
                : isUnderMinParticipants
                ? "Under min"
                : effectiveTotalTravelers === 0
                ? "Select rides"
                : !date
                ? "Pick date"
                : !selectedPackage
                ? "Pick package"
                : "Continue"}
            </button>
          ) : step === "addons" ? (
            <button
              type="button"
              onClick={() => updateStep("customer")}
              className="min-h-[46px] px-7 py-2.5 rounded-full font-bold text-sm bg-[#E85D1A] hover:bg-[#D14E10] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {totalCustomizationsCount > 0 ? "Continue" : "Skip / Next"}
            </button>
          ) : step === "customer" ? (
            <button
              type="button"
              onClick={() => {
                if (validateCustomerData()) {
                  updateStep("payment");
                }
              }}
              className="min-h-[46px] px-7 py-2.5 rounded-full font-bold text-sm bg-[#E85D1A] hover:bg-[#D14E10] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Next step
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleFinalBooking()}
              disabled={isBooking || !agreedToTerms || (paymentMethod === "paypal" && !!paymentSettings?.paypalClientId)}
              className="min-h-[46px] px-6 py-2.5 rounded-full font-bold text-sm bg-[#E85D1A] hover:bg-[#D14E10] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {isBooking ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : paymentMethod === "paypal" && (paymentSettings?.paypalClientId || paymentSettings?.paypalSandboxClientId) ? (
                "Pay with PayPal"
              ) : (
                "Confirm booking"
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
