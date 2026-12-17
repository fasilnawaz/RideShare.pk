export interface RegisterRequest {
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber?: string;
  whatsAppNumber?: string;
  password: string;
  confirmPassword: string;
  gender: number;
  role: 'Passenger' | 'Driver';

  // Driver specific
  vehicleType?: string;
  vehicleRegistrationNumber?: string;
  vehiclePermitNumber?: string;
  city?: string;
  fullAddress?: string;
  cnicNumber?: string;
  drivingLicenseNumber?: string;
  cnicImageBase64?: string;
  cnicFileName?: string;
  licenseImageBase64?: string;
  licenseFileName?: string;
  vehicleDocImageBase64?: string;
  vehicleDocFileName?: string;

  // Mobile OTP
  otpCode?: string;
}

export interface SendOtpRequest {
  phoneNumber: string;
}

export interface VerifyOtpRequest {
  phoneNumber: string;
  code: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface UserDto {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber?: string;
  gender: string;
  isVerified: boolean;
  roles: string[];
  adminLevel?: 'SuperAdmin' | 'SubAdmin' | 'SupportAgent';
  allowedModules?: string[];
}

export interface AuthResponse {
  accessToken?: string;
  refreshToken?: string;
  accessTokenExpiration?: string;
  user?: UserDto;
  requiresPhoneSetup?: boolean;
  googleId?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  avatarUrl?: string;
}

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data?: T;
  errors?: string[];
}
