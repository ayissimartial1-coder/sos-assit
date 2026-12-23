export const emergencyCategories = [
  { id: "general", label: "General emergency", priority: 1 },
  { id: "medical", label: "Medical emergency", priority: 1 },
  { id: "physical_assault", label: "Physical assault", priority: 1 },
  { id: "personal_safety", label: "Personal safety threat", priority: 1 },
  { id: "stalking", label: "Stalking or being followed", priority: 2 },
  { id: "domestic_violence", label: "Domestic violence", priority: 1 },
  { id: "sexual_harassment", label: "Sexual harassment", priority: 2 },
] as const;

export type EmergencyCategoryId = (typeof emergencyCategories)[number]["id"];

export type AlertStatus =
  | "received"
  | "acknowledged"
  | "assigned"
  | "dispatch_confirmed"
  | "resolved"
  | "cancelled";

export interface AlertLocation {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  capturedAt: string;
}

export interface EmergencyAlert {
  id: string;
  userId: string;
  categoryId: EmergencyCategoryId;
  status: AlertStatus;
  createdAt: string;
  location: AlertLocation | null;
}

export const statusLabels: Record<AlertStatus, string> = {
  received: "Received by service",
  acknowledged: "Acknowledged by responder",
  assigned: "Responder assigned",
  dispatch_confirmed: "Dispatch confirmed",
  resolved: "Resolved",
  cancelled: "Cancelled",
};
