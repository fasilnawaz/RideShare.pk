import { Injectable, inject, signal, OnDestroy, NgZone } from '@angular/core';
import * as signalR from '@microsoft/signalr';
import { Subject } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';

export interface RideStatusEvent {
  rideId: string;
  status: string;
  previousStatus?: string;
  message: string;
  changedByUserId?: string;
  at: string;
}

export interface RideLocationEvent {
  rideId: string;
  userId: string;
  role: string;
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  at: string;
}

export interface RideNotificationEvent {
  rideId: string;
  type: string;
  title: string;
  message: string;
  at: string;
}

export interface LiveRideOfferEvent {
  sessionId: string;
  passengerId: string;
  passengerName: string;
  pickupAddress: string;
  dropoffAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropoffLat: number;
  dropoffLng: number;
  estimatedFare: number;
  distanceKm: number;
  seats: number;
  paymentMethod: string;
  expiresAtUtc: string;
  secondsRemaining: number;
}

export interface DispatchStatusEvent {
  sessionId: string;
  passengerId: string;
  passengerName: string;
  pickupAddress: string;
  dropoffAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropoffLat: number;
  dropoffLng: number;
  fare: number;
  paymentMethod: string;
  seats: number;
  currentDriverIndex: number;
  totalDrivers: number;
  currentDriver?: any;
  secondsRemaining: number;
  status: string;
  acceptedRideId?: string;
  boardingOtp?: string;
  candidateDrivers?: any[];
}

export interface DriverLocationUpdateEvent {
  rideId: string;
  driverId: string;
  lat: number;
  lng: number;
  accuracyMeters?: number;
  heading?: number;
  speedKmh?: number;
  distanceToPickupKm?: number;
  etaMinutes?: number;
  at: string;
}

/** Same working service + NgZone so UI updates without click */
@Injectable({ providedIn: 'root' })
export class SignalRService implements OnDestroy {
  private auth = inject(AuthService);
  private zone = inject(NgZone);
  private connection: signalR.HubConnection | null = null;
  private joinedRideId: string | null = null;
  private connecting: Promise<void> | null = null;

  readonly connectionState = signal<'disconnected' | 'connecting' | 'connected' | 'reconnecting'>('disconnected');
  readonly status$ = new Subject<RideStatusEvent>();
  readonly location$ = new Subject<RideLocationEvent>();
  readonly notification$ = new Subject<RideNotificationEvent>();
  readonly joined$ = new Subject<{ rideId: string }>();
  readonly chatMessage$ = new Subject<any>();
  readonly userNotification$ = new Subject<any>();
  readonly sos$ = new Subject<any>();
  readonly supportMessage$ = new Subject<any>();
  readonly sosAlert$ = new Subject<any>();
  readonly sosLocation$ = new Subject<any>();
  readonly sosAcknowledged$ = new Subject<any>();
  readonly sosResolved$ = new Subject<any>();
  readonly sosCancelledSafe$ = new Subject<any>();
  readonly riderStatusUpdated$ = new Subject<any>();
  readonly liveRideOffer$ = new Subject<LiveRideOfferEvent>();
  readonly offerExpired$ = new Subject<{ sessionId: string; reason: string }>();
  readonly dispatchStatus$ = new Subject<DispatchStatusEvent>();
  readonly rideOfferAccepted$ = new Subject<any>();
  readonly dispatchTimedOut$ = new Subject<{ sessionId: string; message: string }>();
  readonly dispatchCancelled$ = new Subject<{ sessionId: string }>();
  readonly driverLocationUpdated$ = new Subject<DriverLocationUpdateEvent>();
  readonly passengerLocationUpdated$ = new Subject<any>();
  readonly passengerLocationStopped$ = new Subject<any>();
  readonly passengerOnMyWay$ = new Subject<any>();
  readonly rideCancelled$ = new Subject<any>();
  readonly rideStatusChanged$ = new Subject<any>();
  readonly driverArrived$ = new Subject<any>();
  readonly rideCompleted$ = new Subject<any>();
  readonly driverLocationStreamed$ = new Subject<any>();
  readonly rideStopsUpdated$ = new Subject<any>();
  readonly passengerStopAdded$ = new Subject<any>();
  readonly passengerStopUpdated$ = new Subject<any>();
  readonly passengerStopRemoved$ = new Subject<any>();
  readonly fareUpdated$ = new Subject<any>();
  readonly seatLockUpdated$ = new Subject<any>();
  readonly seatLockConsentRequested$ = new Subject<any>();
  readonly driverCorridorUpdated$ = new Subject<any>();
  readonly driverAvailabilityChanged$ = new Subject<any>();
  readonly driverStatusUpdated$ = new Subject<any>();
  readonly supportTicketUpdated$ = new Subject<any>();
  readonly sosStatusChanged$ = new Subject<any>();
  readonly systemSettingsUpdated$ = new Subject<any>();
  readonly seatAvailabilityUpdated$ = new Subject<any>();
  readonly passengerRequestReceived$ = new Subject<any>();
  readonly driverWalletUpdated$ = new Subject<any>();
  readonly walletUpdated$ = new Subject<any>();
  readonly rideRequestReceived$ = new Subject<any>();
  readonly rideRequestTaken$ = new Subject<any>();
  readonly topUpRequested$ = new Subject<any>();
  readonly topUpApproved$ = new Subject<any>();
  readonly topUpRejected$ = new Subject<any>();
  readonly rideHistoryUpdated$ = new Subject<any>();
  readonly rideRated$ = new Subject<any>();
  readonly reconnected$ = new Subject<void>();

  private hubUrl(): string {
    const base = (environment as any).signalRUrl
      || environment.apiUrl.replace(/\/api\/v1\/?$/, '') + '/hubs';
    return `${base.replace(/\/$/, '')}/ride`;
  }

  async connect(): Promise<void> {
    if (this.connection?.state === signalR.HubConnectionState.Connected) return;
    if (this.connection?.state === signalR.HubConnectionState.Reconnecting) return;
    if (this.connecting) return this.connecting;

    const token = this.auth.getAccessToken();
    if (!token) {
      this.connectionState.set('disconnected');
      throw new Error('Not authenticated');
    }

    if (this.connection) {
      try { await this.connection.stop(); } catch { /* */ }
      this.connection = null;
    }

    this.connectionState.set('connecting');
    this.connecting = (async () => {
      const conn = new signalR.HubConnectionBuilder()
        .withUrl(this.hubUrl(), {
          accessTokenFactory: () => this.auth.getAccessToken() || '',
          transport: signalR.HttpTransportType.WebSockets | signalR.HttpTransportType.LongPolling
        })
        .withAutomaticReconnect([0, 2000, 5000, 10000, 30000])
        .configureLogging(signalR.LogLevel.Warning)
        .build();
      this.connection = conn;

      conn.onreconnecting(() => this.zone.run(() => this.connectionState.set('reconnecting')));
      conn.onreconnected(async () => {
        this.zone.run(() => this.connectionState.set('connected'));
        if (this.joinedRideId) {
          try { await conn.invoke('JoinRide', this.joinedRideId); } catch { /* */ }
        }
        this.zone.run(() => this.reconnected$.next());
      });
      conn.onclose(() => this.zone.run(() => this.connectionState.set('disconnected')));

      const emit = <T>(sub: Subject<T>, e: T) => this.zone.run(() => sub.next(e));
      conn.on('ReceiveRideStatus', (e: RideStatusEvent) => emit(this.status$, e));
      conn.on('ReceiveLocation', (e: RideLocationEvent) => emit(this.location$, e));
      conn.on('ReceiveNotification', (e: RideNotificationEvent) => emit(this.notification$, e));
      conn.on('JoinedRide', (e: { rideId: string }) => emit(this.joined$, e));
      conn.on('ReceiveChatMessage', (e: any) => emit(this.chatMessage$, e));
      conn.on('ReceiveUserNotification', (e: any) => emit(this.userNotification$, e));
      conn.on('ReceiveSos', (e: any) => emit(this.sos$, e));
      conn.on('SupportMessageReceived', (e: any) => emit(this.supportMessage$, e));
      conn.on('SosAlertRaised', (e: any) => emit(this.sosAlert$, e));
      conn.on('SosLocationUpdated', (e: any) => emit(this.sosLocation$, e));
      conn.on('SosAlertAcknowledged', (e: any) => emit(this.sosAcknowledged$, e));
      conn.on('SosAlertResolved', (e: any) => emit(this.sosResolved$, e));
      conn.on('SosCancelledSafe', (e: any) => emit(this.sosCancelledSafe$, e));
      conn.on('RiderStatusUpdated', (e: any) => emit(this.riderStatusUpdated$, e));
      conn.on('IncomingLiveRideOffer', (e: LiveRideOfferEvent) => emit(this.liveRideOffer$, e));
      conn.on('OfferExpired', (e: any) => emit(this.offerExpired$, e));
      conn.on('DispatchStatusUpdated', (e: DispatchStatusEvent) => emit(this.dispatchStatus$, e));
      conn.on('RideOfferAccepted', (e: any) => emit(this.rideOfferAccepted$, e));
      conn.on('DispatchTimedOut', (e: any) => emit(this.dispatchTimedOut$, e));
      conn.on('DispatchCancelled', (e: any) => emit(this.dispatchCancelled$, e));
      conn.on('DriverLocationUpdated', (e: DriverLocationUpdateEvent) => emit(this.driverLocationUpdated$, e));
      conn.on('PassengerLocationUpdated', (e: any) => emit(this.passengerLocationUpdated$, e));
      conn.on('PassengerLocationStopped', (e: any) => emit(this.passengerLocationStopped$, e));
      conn.on('PassengerOnMyWay', (e: any) => emit(this.passengerOnMyWay$, e));
      conn.on('RideCancelled', (e: any) => emit(this.rideCancelled$, e));
      conn.on('RideStatusChanged', (e: any) => emit(this.rideStatusChanged$, e));
      conn.on('DriverArrived', (e: any) => emit(this.driverArrived$, e));
      conn.on('RideCompleted', (e: any) => emit(this.rideCompleted$, e));
      conn.on('DriverLocationStreamed', (e: any) => emit(this.driverLocationStreamed$, e));
      conn.on('RideStopsUpdated', (e: any) => emit(this.rideStopsUpdated$, e));
      conn.on('PassengerStopAdded', (e: any) => emit(this.passengerStopAdded$, e));
      conn.on('PassengerStopUpdated', (e: any) => emit(this.passengerStopUpdated$, e));
      conn.on('PassengerStopRemoved', (e: any) => emit(this.passengerStopRemoved$, e));
      conn.on('FareUpdated', (e: any) => emit(this.fareUpdated$, e));
      conn.on('SeatLockUpdated', (e: any) => emit(this.seatLockUpdated$, e));
      conn.on('SeatLockConsentRequested', (e: any) => emit(this.seatLockConsentRequested$, e));
      conn.on('DriverCorridorUpdated', (e: any) => emit(this.driverCorridorUpdated$, e));
      conn.on('DriverAvailabilityChanged', (e: any) => emit(this.driverAvailabilityChanged$, e));
      conn.on('DriverStatusUpdated', (e: any) => emit(this.driverStatusUpdated$, e));
      conn.on('SupportTicketUpdated', (e: any) => emit(this.supportTicketUpdated$, e));
      conn.on('SosStatusChanged', (e: any) => emit(this.sosStatusChanged$, e));
      conn.on('SystemSettingsUpdated', (e: any) => emit(this.systemSettingsUpdated$, e));
      conn.on('SeatAvailabilityUpdated', (e: any) => emit(this.seatAvailabilityUpdated$, e));
      conn.on('PassengerRequestReceived', (e: any) => emit(this.passengerRequestReceived$, e));
      conn.on('DriverWalletUpdated', (e: any) => emit(this.driverWalletUpdated$, e));
      conn.on('WalletUpdated', (e: any) => emit(this.walletUpdated$, e));
      conn.on('RideRequestReceived', (e: any) => emit(this.rideRequestReceived$, e));
      conn.on('RideRequestTaken', (e: any) => emit(this.rideRequestTaken$, e));
      conn.on('TopUpRequested', (e: any) => emit(this.topUpRequested$, e));
      conn.on('TopUpApproved', (e: any) => emit(this.topUpApproved$, e));
      conn.on('TopUpRejected', (e: any) => emit(this.topUpRejected$, e));
      conn.on('RideHistoryUpdated', (e: any) => emit(this.rideHistoryUpdated$, e));
      conn.on('RideRated', (e: any) => emit(this.rideRated$, e));

      try {
        await conn.start();
        this.zone.run(() => this.connectionState.set('connected'));
        if (this.joinedRideId) {
          try { await conn.invoke('JoinRide', this.joinedRideId); } catch { /* */ }
        }
      } catch (err) {
        this.connection = null;
        this.zone.run(() => this.connectionState.set('disconnected'));
        throw err;
      }
    })();

    try { await this.connecting; }
    finally { this.connecting = null; }
  }

  async disconnect(): Promise<void> {
    this.joinedRideId = null;
    if (this.connection) {
      try { await this.connection.stop(); } catch { /* */ }
      this.connection = null;
    }
    this.connectionState.set('disconnected');
  }

  async joinRide(rideId: string): Promise<void> {
    await this.connect();
    if (!this.connection) throw new Error('No connection');
    await this.connection.invoke('JoinRide', rideId);
    this.joinedRideId = rideId;
  }

  async leaveRide(rideId: string): Promise<void> {
    if (!this.connection || this.connection.state !== signalR.HubConnectionState.Connected) {
      this.joinedRideId = null;
      return;
    }
    try { await this.connection.invoke('LeaveRide', rideId); } catch { /* */ }
    if (this.joinedRideId === rideId) this.joinedRideId = null;
  }

  async sendLocation(rideId: string, latitude: number, longitude: number, accuracyMeters?: number): Promise<void> {
    await this.connect();
    if (!this.connection) throw new Error('No connection');
    await this.connection.invoke('SendLocation', rideId, latitude, longitude, accuracyMeters ?? null);
  }

  async updateDriverLocation(
    rideId: string,
    lat: number,
    lng: number,
    heading = 0,
    speedKmh = 0,
    accuracyMeters?: number,
    timestampMs?: number
  ): Promise<void> {
    if (this.connection?.state === signalR.HubConnectionState.Connected) {
      try {
        await this.connection.invoke(
          'UpdateDriverLocation',
          rideId,
          lat,
          lng,
          heading,
          speedKmh,
          accuracyMeters ?? null,
          timestampMs ?? Date.now()
        );
      } catch (err) {
        console.warn('UpdateDriverLocation failed', err);
      }
    }
  }

  async updatePassengerLocation(rideId: string, lat: number, lng: number, accuracy?: number): Promise<void> {
    if (this.connection?.state === signalR.HubConnectionState.Connected) {
      try {
        await this.connection.invoke('UpdatePassengerLocation', rideId, lat, lng, accuracy ?? null);
      } catch (err) {
        console.warn('UpdatePassengerLocation failed', err);
      }
    }
  }

  async stopPassengerLocationShare(rideId: string): Promise<void> {
    if (this.connection?.state === signalR.HubConnectionState.Connected) {
      try {
        await this.connection.invoke('StopPassengerLocationShare', rideId);
      } catch (err) {
        console.warn('StopPassengerLocationShare failed', err);
      }
    }
  }

  async passengerOnMyWay(rideId: string): Promise<void> {
    if (this.connection?.state === signalR.HubConnectionState.Connected) {
      try {
        await this.connection.invoke('PassengerOnMyWay', rideId);
      } catch (err) {
        console.warn('PassengerOnMyWay failed', err);
      }
    }
  }

  get hubConnection(): signalR.HubConnection | null {
    return this.connection;
  }

  async streamDriverLocation(
    lat: number,
    lng: number,
    heading = 0,
    speedKmh = 0,
    origin = '',
    destination = '',
    accuracyMeters?: number,
    timestampMs?: number
  ): Promise<void> {
    if (this.connection?.state === signalR.HubConnectionState.Connected) {
      try {
        await this.connection.invoke(
          'StreamDriverLocation',
          lat,
          lng,
          heading,
          speedKmh,
          origin,
          destination,
          accuracyMeters ?? null,
          timestampMs ?? Date.now()
        );
      } catch (err) {
        console.warn('StreamDriverLocation failed', err);
      }
    }
  }

  async updateRideStops(rideId: string, stops: any): Promise<void> {
    if (this.connection?.state === signalR.HubConnectionState.Connected) {
      try {
        await this.connection.invoke('UpdateRideStops', rideId, stops);
      } catch (err) {
        console.warn('UpdateRideStops failed', err);
      }
    }
  }

  ngOnDestroy(): void {
    void this.disconnect();
    this.status$.complete();
    this.location$.complete();
    this.notification$.complete();
    this.joined$.complete();
    this.chatMessage$.complete();
    this.userNotification$.complete();
    this.sos$.complete();
  }
}
