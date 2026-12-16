/**
 * The subset of Jellyfin's API DTOs we use, checked against the published OpenAPI spec for 10.11.11
 * (https://api.jellyfin.org/openapi/stable/). Field names keep Jellyfin's PascalCase.
 * Only declare what we read: the server may add fields at any time.
 */

export interface PublicSystemInfo {
  ServerName?: string | null
  Version?: string | null
  ProductName?: string | null
  Id?: string | null
  StartupWizardCompleted?: boolean | null
}

export interface UserDto {
  Id: string
  Name?: string | null
  ServerId?: string | null
  PrimaryImageTag?: string | null
  Policy?: { IsAdministrator?: boolean; IsDisabled?: boolean; EnableMediaPlayback?: boolean }
}

export interface AuthenticationResult {
  User: UserDto
  AccessToken?: string | null
  ServerId?: string | null
}

export interface QuickConnectResult {
  Authenticated: boolean
  Secret: string
  Code: string
}

export interface UserItemDataDto {
  Rating?: number | null
  PlayedPercentage?: number | null
  UnplayedItemCount?: number | null
  PlaybackPositionTicks?: number
  PlayCount?: number
  IsFavorite?: boolean
  Likes?: boolean | null
  LastPlayedDate?: string | null
  Played?: boolean
}

export type PersonKind = 'Actor' | 'Director' | 'Writer' | 'GuestStar' | 'Producer' | string

export interface BaseItemPerson {
  Id: string
  Name?: string | null
  Role?: string | null
  Type?: PersonKind
  PrimaryImageTag?: string | null
}

export interface MediaUrl {
  Url?: string | null
  Name?: string | null
}

export interface MediaStream {
  Type?: 'Video' | 'Audio' | 'Subtitle' | 'EmbeddedImage' | string
  Codec?: string | null
  BitDepth?: number | null
  VideoRange?: 'SDR' | 'HDR' | 'Unknown' | string
  Width?: number | null
  Height?: number | null
  IsDefault?: boolean
  Index?: number
}

export interface MediaSourceInfo {
  Id?: string | null
  /** Comma-separated for some formats, e.g. "mov,mp4,m4a,3gp,3g2,mj2". */
  Container?: string | null
  Protocol?: 'File' | 'Http' | string
  IsRemote?: boolean
  RunTimeTicks?: number | null
  SupportsDirectPlay?: boolean
  SupportsDirectStream?: boolean
  SupportsTranscoding?: boolean
  MediaStreams?: MediaStream[] | null
}

export type BaseItemKind =
  | 'Movie'
  | 'Series'
  | 'Episode'
  | 'Season'
  | 'BoxSet'
  | 'Trailer'
  | 'Video'
  | string

export interface BaseItemDto {
  Id: string
  Name?: string | null
  OriginalTitle?: string | null
  ServerId?: string | null
  Type?: BaseItemKind
  ProductionYear?: number | null
  PremiereDate?: string | null
  DateCreated?: string | null
  RunTimeTicks?: number | null
  Overview?: string | null
  Taglines?: string[] | null
  Genres?: string[] | null
  Tags?: string[] | null
  Studios?: Array<{ Name?: string | null; Id: string }> | null
  People?: BaseItemPerson[] | null
  CommunityRating?: number | null
  CriticRating?: number | null
  OfficialRating?: string | null
  ProviderIds?: Record<string, string | null> | null
  RemoteTrailers?: MediaUrl[] | null
  LocalTrailerCount?: number | null
  UserData?: UserItemDataDto | null
  ImageTags?: Record<string, string> | null
  BackdropImageTags?: string[] | null
  ImageBlurHashes?: Record<string, Record<string, string>> | null
  RecursiveItemCount?: number | null
  ChildCount?: number | null
  Status?: string | null
  MediaSources?: MediaSourceInfo[] | null
  SeriesId?: string | null
  ParentIndexNumber?: number | null
  IndexNumber?: number | null
}

export interface BaseItemDtoQueryResult {
  Items: BaseItemDto[]
  TotalRecordCount: number
  StartIndex: number
}

export interface DisplayPreferencesDto {
  Id?: string | null
  CustomPrefs?: Record<string, string | null>
  Client?: string | null
  [key: string]: unknown
}

/** `ItemFields` requested for the library sync: everything the recommender and the cards need, nothing heavier. */
export const LIBRARY_FIELDS = [
  'DateCreated',
  'Genres',
  'Tags',
  'Studios',
  'People',
  'Overview',
  'Taglines',
  'OriginalTitle',
  'ProviderIds',
  'RemoteTrailers',
  'LocalTrailerCount',
  'RecursiveItemCount',
  'ChildCount',
] as const

export const TICKS_PER_MINUTE = 600_000_000
