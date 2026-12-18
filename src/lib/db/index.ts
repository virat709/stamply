import * as server from "./server";
import type * as localTypes from "./local";

/** All browser data access talks to /api/* (server-trusted). */
export const impl = server as unknown as typeof localTypes;

export const listBusinesses = impl.listBusinesses;
export const getBusiness = impl.getBusiness;
export const saveBusiness = impl.saveBusiness;
export const createBusiness = impl.createBusiness;
export const getOwnerBusinesses = impl.getOwnerBusinesses;
export const getCard = impl.getCard;
export const getCardWithBusiness = (impl as typeof localTypes & typeof server).getCardWithBusiness;
export const getCardFor = impl.getCardFor;
export const getOrCreateCard = impl.getOrCreateCard;
export const addStamp = impl.addStamp;
export const addStampByContact = (impl as typeof localTypes & typeof server).addStampByContact;
export const redeemReward = impl.redeemReward;
export const requestRewardClaim = (impl as typeof localTypes & typeof server).requestRewardClaim;
export const listReadyRedemptions = (impl as typeof localTypes & typeof server).listReadyRedemptions;
export const createStampToken = impl.createStampToken;
export const getStampToken = impl.getStampToken;
export const getBusinessStats = impl.getBusinessStats;
export const submitReview = impl.submitReview;
export const listReviews = impl.listReviews;
export const submitCollect = (impl as typeof localTypes & typeof server).submitCollect;
export const lookupCard = (impl as typeof localTypes & typeof server).lookupCard;
export const claimAfterVerification = (impl as typeof localTypes & typeof server).claimAfterVerification;
export const getVerificationRequest = impl.getVerificationRequest;
export const listVerificationRequests = impl.listVerificationRequests;
export const approveVerificationRequest = impl.approveVerificationRequest;
