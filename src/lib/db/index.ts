import { isFirebaseConfigured, isDemoModeBlocked } from "@/lib/firebase";
import * as local from "./local";
import * as server from "./server";

/** Firebase configured -> the browser talks only to /api/* (server-trusted).
 *  Production without Firebase -> still the API (which fails closed) so no
 *  device-local demo account can ever pretend to be a real tenant.
 *  Development without Firebase -> localStorage demo. */
export const impl = (isFirebaseConfigured || isDemoModeBlocked ? server : local) as unknown as typeof local;

export const listBusinesses = impl.listBusinesses;
export const getBusiness = impl.getBusiness;
export const saveBusiness = impl.saveBusiness;
export const createBusiness = impl.createBusiness;
export const getOwnerBusinesses = impl.getOwnerBusinesses;
export const getCard = impl.getCard;
export const getCardWithBusiness = (impl as typeof local & typeof server).getCardWithBusiness;
export const getCardFor = impl.getCardFor;
export const getOrCreateCard = impl.getOrCreateCard;
export const addStamp = impl.addStamp;
export const addStampByContact = (impl as typeof local & typeof server).addStampByContact;
export const redeemReward = impl.redeemReward;
export const requestRewardClaim = (impl as typeof local & typeof server).requestRewardClaim;
export const listReadyRedemptions = (impl as typeof local & typeof server).listReadyRedemptions;
export const createStampToken = impl.createStampToken;
export const getStampToken = impl.getStampToken;
export const getBusinessStats = impl.getBusinessStats;
export const submitReview = impl.submitReview;
export const listReviews = impl.listReviews;
export const submitCollect = (impl as typeof local & typeof server).submitCollect;
export const lookupCard = (impl as typeof local & typeof server).lookupCard;
export const claimAfterVerification = (impl as typeof local & typeof server).claimAfterVerification;
export const getVerificationRequest = impl.getVerificationRequest;
export const listVerificationRequests = impl.listVerificationRequests;
export const approveVerificationRequest = impl.approveVerificationRequest;
