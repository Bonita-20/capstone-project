export async function runMaintenance({ bookingService, waitlistService }) {
  const bookingsResult = await bookingService.expirePendingBookings();
  const offersResult = await waitlistService.expireOffers();

  return {
    expiredBookings: bookingsResult.expiredCount,
    expiredOffers: offersResult.expiredCount,
    createdOffers: [...bookingsResult.createdOffers, ...offersResult.createdOffers],
  };
}
