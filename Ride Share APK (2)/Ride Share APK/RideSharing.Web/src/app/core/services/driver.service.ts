import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from '../models/auth.models';

export interface DriverProfile {
  id?: string;
  userId: string;
  licenseNumber?: string;
  licenseExpiryDate?: string;
  yearsOfExperience: number;
  verificationStatus: string;
  isAvailable: boolean;
  notes?: string;
  fullName: string;
  email: string;
  phone?: string;
  city?: string;
  gender?: string;
  bio?: string;
  averageRating?: number;
  totalRidesCompleted?: number;
}

export interface UpdateDriverProfileRequest {
  licenseNumber?: string;
  licenseExpiryDate?: string | null;
  yearsOfExperience: number;
  isAvailable: boolean;
  notes?: string;
}

export interface DriverWalletSummary {
  balance: number;
  commissionPercent: number;
  lowBalance: boolean;
  canAcceptRides: boolean;
  totalCommissionPaid: number;
  status: 'Active' | 'Low balance' | 'Blocked';
  statusMessage: string;
}

export interface DriverWalletTransaction {
  id: string;
  type: 'Commission' | 'TopUp' | 'Adjustment';
  amount: number;
  balanceAfter: number;
  rideId?: string;
  reference?: string;
  description?: string;
  createdAt: string;
}

export interface RechargeInfo {
  easypaisaNumber: string;
  accountTitle: string;
  instructions: string;
  minAmount: number;
  commissionPercent: number;
  lowBalanceThreshold: number;
}

export interface CreateTopUpRequest {
  amount: number;
  senderPhone: string;
  transactionId: string;
  screenshotUrl?: string;
}

export interface TopUpRequest {
  id: string;
  driverId: string;
  driverName: string;
  driverPhone: string;
  amount: number;
  senderPhone: string;
  transactionId: string;
  screenshotUrl?: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  adminNote?: string;
  createdAt: string;
  reviewedAt?: string;
}

export interface DriverRidePassenger {
  name: string;
  seats: number;
}

export interface DriverRide {
  id: string;
  status: 'Confirmed' | 'InProgress' | 'Completed' | 'Cancelled';
  pickupAddress: string;
  dropoffAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropoffLat: number;
  dropoffLng: number;
  routePolyline?: string;
  distanceKm: number;
  fare: number;
  commissionCharged: number;
  paymentMethod: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  passengers: DriverRidePassenger[];
}

export interface DriverRidesResponse {
  activeCount: number;
  completedCount: number;
  cancelledCount: number;
  total: number;
  page: number;
  pageSize: number;
  data: DriverRide[];
}

export interface PerformanceDayChart {
  date: string;
  label: string;
  grossEarnings: number;
  platformFee: number;
  netEarnings: number;
  ridesCount: number;
}

export interface PerformanceReview {
  id: string;
  stars: number;
  comment: string;
  createdAt: string;
  passengerFirstName: string;
}

export interface DriverPerformance {
  range: 'week' | 'month' | 'all';
  completedRides: number;
  cancelledRides: number;
  acceptanceRate: number;
  cancellationRate: number;
  grossEarnings: number;
  platformFeesPaid: number;
  netEarnings: number;
  averageRating: number;
  onlineHours: number;
  chart: PerformanceDayChart[];
  reviews: PerformanceReview[];
}

export interface IncomingRideRequest {
  id: string;
  passengerId: string;
  passengerFirstName: string;
  pickupAddress: string;
  dropoffAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropoffLat: number;
  dropoffLng: number;
  distanceKm: number;
  etaMinutes: number;
  fare: number;
  platformFee: number;
  seats: number;
  paymentMethod: string;
  requestedTime: string;
  status: string;
}

@Injectable({ providedIn: 'root' })
export class DriverService {
  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/drivers`;
  private reqBase = `${environment.apiUrl}/ride-requests`;

  getMe(): Observable<ApiResponse<DriverProfile>> {
    return this.http.get<ApiResponse<DriverProfile>>(`${this.base}/me`);
  }

  updateMe(body: UpdateDriverProfileRequest): Observable<ApiResponse<DriverProfile>> {
    return this.http.put<ApiResponse<DriverProfile>>(`${this.base}/me`, body);
  }

  toggleAvailability(isAvailable: boolean): Observable<ApiResponse<any>> {
    return this.http.put<ApiResponse<any>>(`${this.base}/me/availability`, { isAvailable });
  }

  // Wallet
  getWallet(): Observable<ApiResponse<DriverWalletSummary>> {
    return this.http.get<ApiResponse<DriverWalletSummary>>(`${this.base}/me/wallet`);
  }

  getWalletTransactions(type?: string, page = 1, pageSize = 20): Observable<ApiResponse<DriverWalletTransaction[]>> {
    let params = new HttpParams().set('page', page.toString()).set('pageSize', pageSize.toString());
    if (type && type !== 'all') {
      params = params.set('type', type);
    }
    return this.http.get<ApiResponse<DriverWalletTransaction[]>>(`${this.base}/me/wallet/transactions`, { params });
  }

  getRechargeInfo(): Observable<ApiResponse<RechargeInfo>> {
    return this.http.get<ApiResponse<RechargeInfo>>(`${this.base}/me/wallet/recharge-info`);
  }

  submitTopUpRequest(body: CreateTopUpRequest | FormData): Observable<ApiResponse<TopUpRequest>> {
    return this.http.post<ApiResponse<TopUpRequest>>(`${this.base}/me/wallet/topup-requests`, body);
  }

  getTopUpRequests(): Observable<ApiResponse<TopUpRequest[]>> {
    return this.http.get<ApiResponse<TopUpRequest[]>>(`${this.base}/me/wallet/topup-requests`);
  }

  // Rides & Performance
  getRides(status?: string, page = 1, pageSize = 10): Observable<ApiResponse<DriverRidesResponse>> {
    let params = new HttpParams().set('page', page.toString()).set('pageSize', pageSize.toString());
    if (status && status !== 'all') {
      params = params.set('status', status);
    }
    return this.http.get<ApiResponse<DriverRidesResponse>>(`${this.base}/me/rides`, { params });
  }

  getPerformance(range: 'week' | 'month' | 'all' = 'week'): Observable<ApiResponse<DriverPerformance>> {
    const params = new HttpParams().set('range', range);
    return this.http.get<ApiResponse<DriverPerformance>>(`${this.base}/me/performance`, { params });
  }

  // Ride Requests
  getRideRequests(status = 'Pending'): Observable<ApiResponse<IncomingRideRequest[]>> {
    const params = new HttpParams().set('status', status);
    return this.http.get<ApiResponse<IncomingRideRequest[]>>(`${this.reqBase}`, { params });
  }

  acceptRideRequest(requestId: string): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.reqBase}/${requestId}/accept`, {});
  }

  declineRideRequest(requestId: string): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.reqBase}/${requestId}/decline`, {});
  }
}
