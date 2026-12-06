export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      access_attempts: {
        Row: {
          at: string
          bucket: string
          id: number
        }
        ComputedFields: never
        Insert: {
          at?: string
          bucket: string
          id?: never
        }
        Update: {
          at?: string
          bucket?: string
          id?: never
        }
        Relationships: []
      }
      agent: {
        Row: {
          applied_today: number | null
          current_job: string | null
          id: number
          last_seen: string | null
          online: boolean | null
          state: string | null
          user_id: string
          version: string | null
        }
        ComputedFields: never
        Insert: {
          applied_today?: number | null
          current_job?: string | null
          id?: number
          last_seen?: string | null
          online?: boolean | null
          state?: string | null
          user_id?: string
          version?: string | null
        }
        Update: {
          applied_today?: number | null
          current_job?: string | null
          id?: number
          last_seen?: string | null
          online?: boolean | null
          state?: string | null
          user_id?: string
          version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_current_job_fkey"
            columns: ["current_job"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_current_job_fkey"
            columns: ["current_job"]
            isOneToOne: false
            referencedRelation: "v_apply_queue"
            referencedColumns: ["id"]
          },
        ]
      }
      answer_picks: {
        Row: {
          answer: string
          created_at: string
          pick_key: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answer: string
          created_at?: string
          pick_key: string
          user_id?: string
        }
        Update: {
          answer?: string
          created_at?: string
          pick_key?: string
          user_id?: string
        }
        Relationships: []
      }
      answers: {
        Row: {
          answer: string
          confirmed: boolean | null
          created_at: string | null
          field_type: string | null
          generated: boolean | null
          id: string
          last_used: string | null
          options: NonNullable<Json>
          provenance: string | null
          provenance_at: string | null
          q_key: string
          question: string
          reusable: boolean | null
          times_used: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answer: string
          confirmed?: boolean | null
          created_at?: string | null
          field_type?: string | null
          generated?: boolean | null
          id?: string
          last_used?: string | null
          options?: NonNullable<Json>
          provenance?: string | null
          provenance_at?: string | null
          q_key: string
          question: string
          reusable?: boolean | null
          times_used?: number | null
          user_id?: string
        }
        Update: {
          answer?: string
          confirmed?: boolean | null
          created_at?: string | null
          field_type?: string | null
          generated?: boolean | null
          id?: string
          last_used?: string | null
          options?: NonNullable<Json>
          provenance?: string | null
          provenance_at?: string | null
          q_key?: string
          question?: string
          reusable?: boolean | null
          times_used?: number | null
          user_id?: string
        }
        Relationships: []
      }
      app_owner: {
        Row: {
          user_id: string
        }
        ComputedFields: never
        Insert: {
          user_id: string
        }
        Update: {
          user_id?: string
        }
        Relationships: []
      }
      application_evidence: {
        Row: {
          at: string
          field_count: number
          fields: NonNullable<Json>
          id: number
          job_id: string
          stage: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          field_count?: number
          fields?: NonNullable<Json>
          id?: never
          job_id: string
          stage?: string
          user_id?: string
        }
        Update: {
          at?: string
          field_count?: number
          fields?: NonNullable<Json>
          id?: never
          job_id?: string
          stage?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "application_evidence_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_evidence_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "v_apply_queue"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_evidence_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["user_id"]
          },
        ]
      }
      archive_ledger: {
        Row: {
          bytes: number
          codec: string
          created_at: string
          cutoffs: Json | null
          format: number
          id: number
          ids_digest: NonNullable<Json>
          kept: number
          kind: string
          packs: string[] | null
          part: number
          path: string
          period: string
          raw_bytes: number
          removed_at: string | null
          row_counts: NonNullable<Json>
          sha256: string
          state: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          bytes: number
          codec?: string
          created_at?: string
          cutoffs?: Json | null
          format?: number
          id?: never
          ids_digest: NonNullable<Json>
          kept?: number
          kind?: string
          packs?: string[] | null
          part?: number
          path: string
          period: string
          raw_bytes: number
          removed_at?: string | null
          row_counts: NonNullable<Json>
          sha256: string
          state?: string
          user_id: string
        }
        Update: {
          bytes?: number
          codec?: string
          created_at?: string
          cutoffs?: Json | null
          format?: number
          id?: never
          ids_digest?: NonNullable<Json>
          kept?: number
          kind?: string
          packs?: string[] | null
          part?: number
          path?: string
          period?: string
          raw_bytes?: number
          removed_at?: string | null
          row_counts?: NonNullable<Json>
          sha256?: string
          state?: string
          user_id?: string
        }
        Relationships: []
      }
      archive_pack_entries: {
        Row: {
          entry: string
          pack_id: number
        }
        ComputedFields: never
        Insert: {
          entry: string
          pack_id: number
        }
        Update: {
          entry?: string
          pack_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "archive_pack_entries_pack_id_fkey"
            columns: ["pack_id"]
            isOneToOne: false
            referencedRelation: "archive_packs"
            referencedColumns: ["id"]
          },
        ]
      }
      archive_pack_secret: {
        Row: {
          created_at: string
          id: number
          secret: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: number
          secret: string
        }
        Update: {
          created_at?: string
          id?: number
          secret?: string
        }
        Relationships: []
      }
      archive_packs: {
        Row: {
          bytes: number
          created_at: string
          entries: number
          id: number
          path: string
          raw_bytes: number
          sha256: string
        }
        ComputedFields: never
        Insert: {
          bytes: number
          created_at?: string
          entries: number
          id?: never
          path: string
          raw_bytes: number
          sha256: string
        }
        Update: {
          bytes?: number
          created_at?: string
          entries?: number
          id?: never
          path?: string
          raw_bytes?: number
          sha256?: string
        }
        Relationships: []
      }
      archive_pending: {
        Row: {
          ledger_id: number
          row_id: string
          tbl: string
          ver: string | null
        }
        ComputedFields: never
        Insert: {
          ledger_id: number
          row_id: string
          tbl: string
          ver?: string | null
        }
        Update: {
          ledger_id?: number
          row_id?: string
          tbl?: string
          ver?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "archive_pending_ledger_id_fkey"
            columns: ["ledger_id"]
            isOneToOne: false
            referencedRelation: "archive_ledger"
            referencedColumns: ["id"]
          },
        ]
      }
      archive_stubs: {
        Row: {
          applied_at: string | null
          company: string
          job_id: string
          ledger_id: number
          location: string | null
          status: string
          title: string | null
          url_hash: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string | null
          company?: string
          job_id: string
          ledger_id: number
          location?: string | null
          status: string
          title?: string | null
          url_hash: number
          user_id: string
        }
        Update: {
          applied_at?: string | null
          company?: string
          job_id?: string
          ledger_id?: number
          location?: string | null
          status?: string
          title?: string | null
          url_hash?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "archive_stubs_ledger_id_fkey"
            columns: ["ledger_id"]
            isOneToOne: false
            referencedRelation: "archive_ledger"
            referencedColumns: ["id"]
          },
        ]
      }
      assessments: {
        Row: {
          ai_stance: string
          brief: Json | null
          closed_reason: string | null
          completed_at: string | null
          completed_by: string | null
          delegation: string
          due_at: string | null
          due_from: string | null
          due_text: string | null
          early_reminded_at: string | null
          executor: string
          executor_reason: string | null
          final_reminded_at: string | null
          id: string
          invited_at: string
          job_id: string | null
          kind: string
          link: string | null
          message_id: string
          nudged_at: string | null
          nudges: number
          page_checked_at: string | null
          page_status: string | null
          permission_evidence: NonNullable<Json>
          practice: NonNullable<Json>
          provider: string | null
          provider_key: string | null
          queued_job_id: string | null
          ready: NonNullable<Json>
          reminded_at: string | null
          reopened_at: string | null
          resumed_at: string | null
          source: string
          status: string
          submission: Json | null
          test_kind: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ai_stance?: string
          brief?: Json | null
          closed_reason?: string | null
          completed_at?: string | null
          completed_by?: string | null
          delegation?: string
          due_at?: string | null
          due_from?: string | null
          due_text?: string | null
          early_reminded_at?: string | null
          executor?: string
          executor_reason?: string | null
          final_reminded_at?: string | null
          id?: string
          invited_at?: string
          job_id?: string | null
          kind?: string
          link?: string | null
          message_id: string
          nudged_at?: string | null
          nudges?: number
          page_checked_at?: string | null
          page_status?: string | null
          permission_evidence?: NonNullable<Json>
          practice?: NonNullable<Json>
          provider?: string | null
          provider_key?: string | null
          queued_job_id?: string | null
          ready?: NonNullable<Json>
          reminded_at?: string | null
          reopened_at?: string | null
          resumed_at?: string | null
          source?: string
          status?: string
          submission?: Json | null
          test_kind?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          ai_stance?: string
          brief?: Json | null
          closed_reason?: string | null
          completed_at?: string | null
          completed_by?: string | null
          delegation?: string
          due_at?: string | null
          due_from?: string | null
          due_text?: string | null
          early_reminded_at?: string | null
          executor?: string
          executor_reason?: string | null
          final_reminded_at?: string | null
          id?: string
          invited_at?: string
          job_id?: string | null
          kind?: string
          link?: string | null
          message_id?: string
          nudged_at?: string | null
          nudges?: number
          page_checked_at?: string | null
          page_status?: string | null
          permission_evidence?: NonNullable<Json>
          practice?: NonNullable<Json>
          provider?: string | null
          provider_key?: string | null
          queued_job_id?: string | null
          ready?: NonNullable<Json>
          reminded_at?: string | null
          reopened_at?: string | null
          resumed_at?: string | null
          source?: string
          status?: string
          submission?: Json | null
          test_kind?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assessments_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessments_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "v_apply_queue"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessments_queued_job_id_fkey"
            columns: ["queued_job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessments_queued_job_id_fkey"
            columns: ["queued_job_id"]
            isOneToOne: false
            referencedRelation: "v_apply_queue"
            referencedColumns: ["id"]
          },
        ]
      }
      board_routes: {
        Row: {
          board: string
          decided_at: string
          dest_ats: string | null
          direct_job_id: string | null
          handoff: Json | null
          job_id: string
          opened_at: string | null
          reason: string | null
          route: string
          user_id: string
          via: string | null
        }
        ComputedFields: never
        Insert: {
          board: string
          decided_at?: string
          dest_ats?: string | null
          direct_job_id?: string | null
          handoff?: Json | null
          job_id: string
          opened_at?: string | null
          reason?: string | null
          route: string
          user_id?: string
          via?: string | null
        }
        Update: {
          board?: string
          decided_at?: string
          dest_ats?: string | null
          direct_job_id?: string | null
          handoff?: Json | null
          job_id?: string
          opened_at?: string | null
          reason?: string | null
          route?: string
          user_id?: string
          via?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "board_routes_direct_job_id_fkey"
            columns: ["direct_job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "board_routes_direct_job_id_fkey"
            columns: ["direct_job_id"]
            isOneToOne: false
            referencedRelation: "v_apply_queue"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "board_routes_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "board_routes_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "v_apply_queue"
            referencedColumns: ["id"]
          },
        ]
      }
      board_search_log: {
        Row: {
          at: string
          board: string
          calls: number
          employers: number
          http_status: number | null
          id: number
          ms: number | null
          outcome: string
          postings: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          board: string
          calls?: number
          employers?: number
          http_status?: number | null
          id?: never
          ms?: number | null
          outcome: string
          postings?: number
          user_id?: string
        }
        Update: {
          at?: string
          board?: string
          calls?: number
          employers?: number
          http_status?: number | null
          id?: never
          ms?: number | null
          outcome?: string
          postings?: number
          user_id?: string
        }
        Relationships: []
      }
      booking_requests: {
        Row: {
          acceptable: NonNullable<Json>
          created_at: string
          evidence: Json | null
          id: string
          job_id: string | null
          link: string
          message_id: string
          minutes: number
          pressed_at: string | null
          provider: string
          slot_end: string | null
          slot_start: string | null
          state: string
          stop_reason: string | null
          updated_at: string
          user_id: string
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          acceptable?: NonNullable<Json>
          created_at?: string
          evidence?: Json | null
          id?: string
          job_id?: string | null
          link: string
          message_id: string
          minutes?: number
          pressed_at?: string | null
          provider: string
          slot_end?: string | null
          slot_start?: string | null
          state?: string
          stop_reason?: string | null
          updated_at?: string
          user_id?: string
          valid_until?: string | null
        }
        Update: {
          acceptable?: NonNullable<Json>
          created_at?: string
          evidence?: Json | null
          id?: string
          job_id?: string | null
          link?: string
          message_id?: string
          minutes?: number
          pressed_at?: string | null
          provider?: string
          slot_end?: string | null
          slot_start?: string | null
          state?: string
          stop_reason?: string | null
          updated_at?: string
          user_id?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "booking_requests_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_requests_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "v_apply_queue"
            referencedColumns: ["id"]
          },
        ]
      }
      call_keys: {
        Row: {
          agent_id: string | null
          agent_version: string | null
          call_jurisdiction: string | null
          id: number
          phone_id: string | null
          phone_number: string | null
          phone_sid: string | null
          phone_token: string | null
          updated_at: string
          user_id: string
          voice_id: string | null
          voice_key: string | null
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          agent_version?: string | null
          call_jurisdiction?: string | null
          id?: number
          phone_id?: string | null
          phone_number?: string | null
          phone_sid?: string | null
          phone_token?: string | null
          updated_at?: string
          user_id?: string
          voice_id?: string | null
          voice_key?: string | null
        }
        Update: {
          agent_id?: string | null
          agent_version?: string | null
          call_jurisdiction?: string | null
          id?: number
          phone_id?: string | null
          phone_number?: string | null
          phone_sid?: string | null
          phone_token?: string | null
          updated_at?: string
          user_id?: string
          voice_id?: string | null
          voice_key?: string | null
        }
        Relationships: []
      }
      candidate_knowledge: {
        Row: {
          built_at: string
          summary: NonNullable<Json>
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          built_at?: string
          summary?: NonNullable<Json>
          user_id?: string
          version?: number
        }
        Update: {
          built_at?: string
          summary?: NonNullable<Json>
          user_id?: string
          version?: number
        }
        Relationships: []
      }
      communication_actions: {
        Row: {
          created_at: string
          detail: NonNullable<Json>
          due_at: string | null
          id: number
          job_id: string
          key: string
          kind: string
          state: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: NonNullable<Json>
          due_at?: string | null
          id?: never
          job_id: string
          key?: string
          kind: string
          state?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          detail?: NonNullable<Json>
          due_at?: string | null
          id?: never
          job_id?: string
          key?: string
          kind?: string
          state?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "communication_actions_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "communication_actions_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "v_apply_queue"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "communication_actions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["user_id"]
          },
        ]
      }
      companies: {
        Row: {
          ats: string
          careers_url: string | null
          created_at: string | null
          enabled: boolean | null
          id: string
          job_count: number | null
          last_error: string | null
          last_pulled: string | null
          name: string
          pod: string | null
          site: string | null
          token: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ats: string
          careers_url?: string | null
          created_at?: string | null
          enabled?: boolean | null
          id?: string
          job_count?: number | null
          last_error?: string | null
          last_pulled?: string | null
          name: string
          pod?: string | null
          site?: string | null
          token: string
          user_id?: string
        }
        Update: {
          ats?: string
          careers_url?: string | null
          created_at?: string | null
          enabled?: boolean | null
          id?: string
          job_count?: number | null
          last_error?: string | null
          last_pulled?: string | null
          name?: string
          pod?: string | null
          site?: string | null
          token?: string
          user_id?: string
        }
        Relationships: []
      }
      company_candidates: {
        Row: {
          ats: string | null
          careers_url: string
          checked_at: string | null
          created_at: string | null
          discovery: Json | null
          id: string
          name: string
          note: string | null
          pod: string | null
          resolved_url: string | null
          rootcause: Json | null
          rootcause_at: string | null
          site: string | null
          status: string
          token: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ats?: string | null
          careers_url: string
          checked_at?: string | null
          created_at?: string | null
          discovery?: Json | null
          id?: string
          name: string
          note?: string | null
          pod?: string | null
          resolved_url?: string | null
          rootcause?: Json | null
          rootcause_at?: string | null
          site?: string | null
          status?: string
          token?: string | null
          user_id?: string
        }
        Update: {
          ats?: string | null
          careers_url?: string
          checked_at?: string | null
          created_at?: string | null
          discovery?: Json | null
          id?: string
          name?: string
          note?: string | null
          pod?: string | null
          resolved_url?: string | null
          rootcause?: Json | null
          rootcause_at?: string | null
          site?: string | null
          status?: string
          token?: string | null
          user_id?: string
        }
        Relationships: []
      }
      discovery_rounds: {
        Row: {
          by_source: NonNullable<Json>
          created_at: string
          db_kb: number
          errors: number
          feeds: number
          feeds_found: number
          forbidden: number
          id: number
          kb: number
          mode: string
          ms: number
          not_modified: number
          qualified: number
          requests: number
          saved: number
          sites: number
          started_at: string
          systems: NonNullable<Json>
          unfamiliar: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          by_source?: NonNullable<Json>
          created_at?: string
          db_kb?: number
          errors?: number
          feeds?: number
          feeds_found?: number
          forbidden?: number
          id?: never
          kb?: number
          mode?: string
          ms?: number
          not_modified?: number
          qualified?: number
          requests?: number
          saved?: number
          sites?: number
          started_at: string
          systems?: NonNullable<Json>
          unfamiliar?: NonNullable<Json>
          user_id?: string
        }
        Update: {
          by_source?: NonNullable<Json>
          created_at?: string
          db_kb?: number
          errors?: number
          feeds?: number
          feeds_found?: number
          forbidden?: number
          id?: never
          kb?: number
          mode?: string
          ms?: number
          not_modified?: number
          qualified?: number
          requests?: number
          saved?: number
          sites?: number
          started_at?: string
          systems?: NonNullable<Json>
          unfamiliar?: NonNullable<Json>
          user_id?: string
        }
        Relationships: []
      }
      discovery_sources: {
        Row: {
          created_at: string
          enabled: boolean
          field_map: NonNullable<Json>
          id: string
          kind: string
          label: string | null
          source_kind: string
          split_title: boolean
          updated_at: string
          url: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          field_map?: NonNullable<Json>
          id?: string
          kind?: string
          label?: string | null
          source_kind?: string
          split_title?: boolean
          updated_at?: string
          url: string
          user_id?: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          field_map?: NonNullable<Json>
          id?: string
          kind?: string
          label?: string | null
          source_kind?: string
          split_title?: boolean
          updated_at?: string
          url?: string
          user_id?: string
        }
        Relationships: []
      }
      discovery_sweeps: {
        Row: {
          by_system: NonNullable<Json>
          cold: boolean
          conditional: number
          created_at: string
          deferred: number
          due: number
          employers: number
          errors: number
          id: number
          limited: number
          ms: number
          not_modified: number
          people: number
          read: number
          requests: number
          samples: NonNullable<Json>
          saved: number
          started_at: string
          tiers: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          by_system?: NonNullable<Json>
          cold?: boolean
          conditional?: number
          created_at?: string
          deferred?: number
          due?: number
          employers?: number
          errors?: number
          id?: never
          limited?: number
          ms?: number
          not_modified?: number
          people?: number
          read?: number
          requests?: number
          samples?: NonNullable<Json>
          saved?: number
          started_at: string
          tiers?: NonNullable<Json>
          user_id?: string
        }
        Update: {
          by_system?: NonNullable<Json>
          cold?: boolean
          conditional?: number
          created_at?: string
          deferred?: number
          due?: number
          employers?: number
          errors?: number
          id?: never
          limited?: number
          ms?: number
          not_modified?: number
          people?: number
          read?: number
          requests?: number
          samples?: NonNullable<Json>
          saved?: number
          started_at?: string
          tiers?: NonNullable<Json>
          user_id?: string
        }
        Relationships: []
      }
      email_sync: {
        Row: {
          catchup_at: string | null
          catchup_cursor: string | null
          gmail_history_id: string | null
          id: number
          last_error: string | null
          last_run_at: string | null
          last_seen_at: string | null
          last_status: string | null
          seen_count: number | null
          source: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          catchup_at?: string | null
          catchup_cursor?: string | null
          gmail_history_id?: string | null
          id?: number
          last_error?: string | null
          last_run_at?: string | null
          last_seen_at?: string | null
          last_status?: string | null
          seen_count?: number | null
          source?: string | null
          user_id?: string
        }
        Update: {
          catchup_at?: string | null
          catchup_cursor?: string | null
          gmail_history_id?: string | null
          id?: number
          last_error?: string | null
          last_run_at?: string | null
          last_seen_at?: string | null
          last_status?: string | null
          seen_count?: number | null
          source?: string | null
          user_id?: string
        }
        Relationships: []
      }
      emails: {
        Row: {
          archive_ref: number | null
          body: string | null
          category: string | null
          classify_why: string | null
          confidence: string | null
          created_at: string | null
          direction: string | null
          from_addr: string | null
          id: string
          is_read: boolean | null
          job_id: string | null
          kind: string | null
          message_id: string
          moment: string | null
          notified_at: string | null
          received_at: string | null
          replied_at: string | null
          reply_by: string | null
          reply_draft: string | null
          reply_error: string | null
          reply_kind: string | null
          reply_plan: Json | null
          reply_state: string | null
          snippet: string | null
          subject: string | null
          thread_id: string | null
          to_addr: string | null
          user_id: string
          archive_mail_due: boolean | null
        }
        ComputedFields: "archive_mail_due"
        Insert: {
          archive_ref?: number | null
          body?: string | null
          category?: string | null
          classify_why?: string | null
          confidence?: string | null
          created_at?: string | null
          direction?: string | null
          from_addr?: string | null
          id?: string
          is_read?: boolean | null
          job_id?: string | null
          kind?: string | null
          message_id: string
          moment?: string | null
          notified_at?: string | null
          received_at?: string | null
          replied_at?: string | null
          reply_by?: string | null
          reply_draft?: string | null
          reply_error?: string | null
          reply_kind?: string | null
          reply_plan?: Json | null
          reply_state?: string | null
          snippet?: string | null
          subject?: string | null
          thread_id?: string | null
          to_addr?: string | null
          user_id?: string
        }
        Update: {
          archive_ref?: number | null
          body?: string | null
          category?: string | null
          classify_why?: string | null
          confidence?: string | null
          created_at?: string | null
          direction?: string | null
          from_addr?: string | null
          id?: string
          is_read?: boolean | null
          job_id?: string | null
          kind?: string | null
          message_id?: string
          moment?: string | null
          notified_at?: string | null
          received_at?: string | null
          replied_at?: string | null
          reply_by?: string | null
          reply_draft?: string | null
          reply_error?: string | null
          reply_kind?: string | null
          reply_plan?: Json | null
          reply_state?: string | null
          snippet?: string | null
          subject?: string | null
          thread_id?: string | null
          to_addr?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "emails_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "emails_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "v_apply_queue"
            referencedColumns: ["id"]
          },
        ]
      }
      employer_addresses: {
        Row: {
          branch_key: string
          city: string | null
          confirmed_at: string | null
          country: string
          created_at: string
          employer: string
          employer_key: string
          evidence: string | null
          id: number
          options: NonNullable<Json>
          postal_code: string | null
          provenance: string | null
          reason: string | null
          region: string | null
          research_method: string | null
          role_city: string | null
          role_state: string | null
          role_title: string | null
          source: string | null
          source_url: string | null
          status: string
          street: string | null
          street2: string | null
          updated_at: string
          user_id: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          branch_key?: string
          city?: string | null
          confirmed_at?: string | null
          country?: string
          created_at?: string
          employer: string
          employer_key: string
          evidence?: string | null
          id?: never
          options?: NonNullable<Json>
          postal_code?: string | null
          provenance?: string | null
          reason?: string | null
          region?: string | null
          research_method?: string | null
          role_city?: string | null
          role_state?: string | null
          role_title?: string | null
          source?: string | null
          source_url?: string | null
          status?: string
          street?: string | null
          street2?: string | null
          updated_at?: string
          user_id?: string
          verified_at?: string | null
        }
        Update: {
          branch_key?: string
          city?: string | null
          confirmed_at?: string | null
          country?: string
          created_at?: string
          employer?: string
          employer_key?: string
          evidence?: string | null
          id?: never
          options?: NonNullable<Json>
          postal_code?: string | null
          provenance?: string | null
          reason?: string | null
          region?: string | null
          research_method?: string | null
          role_city?: string | null
          role_state?: string | null
          role_title?: string | null
          source?: string | null
          source_url?: string | null
          status?: string
          street?: string | null
          street2?: string | null
          updated_at?: string
          user_id?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employer_addresses_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["user_id"]
          },
        ]
      }
      employer_places: {
        Row: {
          attribution: string | null
          checked_at: string
          city: string
          employer_key: string
          id: number
          licence: string | null
          name: string | null
          overture_id: string | null
          postal_code: string | null
          region: string
          site_host: string | null
          sources: string[]
          street: string
          verified: boolean
        }
        ComputedFields: never
        Insert: {
          attribution?: string | null
          checked_at?: string
          city: string
          employer_key: string
          id?: never
          licence?: string | null
          name?: string | null
          overture_id?: string | null
          postal_code?: string | null
          region: string
          site_host?: string | null
          sources: string[]
          street: string
          verified?: boolean
        }
        Update: {
          attribution?: string | null
          checked_at?: string
          city?: string
          employer_key?: string
          id?: never
          licence?: string | null
          name?: string | null
          overture_id?: string | null
          postal_code?: string | null
          region?: string
          site_host?: string | null
          sources?: string[]
          street?: string
          verified?: boolean
        }
        Relationships: []
      }
      engine_identity: {
        Row: {
          created_at: string
          login_id: string
          note: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          login_id: string
          note?: string | null
        }
        Update: {
          created_at?: string
          login_id?: string
          note?: string | null
        }
        Relationships: []
      }
      experience: {
        Row: {
          company: string
          created_at: string
          details: string | null
          end_date: string | null
          id: string
          location: string | null
          start_date: string | null
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          company: string
          created_at?: string
          details?: string | null
          end_date?: string | null
          id?: string
          location?: string | null
          start_date?: string | null
          title: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          company?: string
          created_at?: string
          details?: string | null
          end_date?: string | null
          id?: string
          location?: string | null
          start_date?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      external_account_connections: {
        Row: {
          access_token: string | null
          account_label: string | null
          apply_enabled: boolean
          connected_at: string | null
          created_at: string
          id: string
          last_error: string | null
          last_validated_at: string | null
          provider: string
          refresh_token: string | null
          respect_autopilot: boolean
          revoked_at: string | null
          scopes: string[]
          search_enabled: boolean
          status: string
          token_expires_at: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access_token?: string | null
          account_label?: string | null
          apply_enabled?: boolean
          connected_at?: string | null
          created_at?: string
          id?: string
          last_error?: string | null
          last_validated_at?: string | null
          provider: string
          refresh_token?: string | null
          respect_autopilot?: boolean
          revoked_at?: string | null
          scopes?: string[]
          search_enabled?: boolean
          status?: string
          token_expires_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          access_token?: string | null
          account_label?: string | null
          apply_enabled?: boolean
          connected_at?: string | null
          created_at?: string
          id?: string
          last_error?: string | null
          last_validated_at?: string | null
          provider?: string
          refresh_token?: string | null
          respect_autopilot?: boolean
          revoked_at?: string | null
          scopes?: string[]
          search_enabled?: boolean
          status?: string
          token_expires_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "external_account_connections_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["user_id"]
          },
        ]
      }
      geo_cache: {
        Row: {
          created_at: string | null
          found: boolean | null
          lat: number | null
          lon: number | null
          place: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          found?: boolean | null
          lat?: number | null
          lon?: number | null
          place: string
        }
        Update: {
          created_at?: string | null
          found?: boolean | null
          lat?: number | null
          lon?: number | null
          place?: string
        }
        Relationships: []
      }
      google_tokens: {
        Row: {
          access_token: string | null
          connected_at: string | null
          email: string | null
          expires_at: string | null
          id: number
          last_error: string | null
          last_sync_at: string | null
          refresh_token: string | null
          scope: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access_token?: string | null
          connected_at?: string | null
          email?: string | null
          expires_at?: string | null
          id?: number
          last_error?: string | null
          last_sync_at?: string | null
          refresh_token?: string | null
          scope?: string | null
          user_id?: string
        }
        Update: {
          access_token?: string | null
          connected_at?: string | null
          email?: string | null
          expires_at?: string | null
          id?: number
          last_error?: string | null
          last_sync_at?: string | null
          refresh_token?: string | null
          scope?: string | null
          user_id?: string
        }
        Relationships: []
      }
      heartbeat: {
        Row: {
          at: string
          name: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          name: string
        }
        Update: {
          at?: string
          name?: string
        }
        Relationships: []
      }
      job_events: {
        Row: {
          at: string
          detail: Json | null
          id: number
          job_id: string
          kind: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          detail?: Json | null
          id?: never
          job_id: string
          kind: string
          user_id?: string
        }
        Update: {
          at?: string
          detail?: Json | null
          id?: never
          job_id?: string
          kind?: string
          user_id?: string
        }
        Relationships: []
      }
      jobs: {
        Row: {
          applied_at: string | null
          apply_mode: string | null
          apply_url: string | null
          archive_ref: number | null
          assess_reopened_at: string | null
          ats: string | null
          ats_gaps: string[] | null
          ats_match: number | null
          attempts: number | null
          call_at: string | null
          call_note: string | null
          call_ref: string | null
          call_state: string | null
          company: string | null
          confirm_state: string | null
          confirmed_at: string | null
          description: string | null
          distance_miles: number | null
          employment_type: string[] | null
          fit_rank: number | null
          found_at: string | null
          help_reason: string | null
          id: string
          last_error: string | null
          lat: number | null
          location: string | null
          lon: number | null
          phone: string | null
          posted_at: string | null
          remote: boolean | null
          reoffered_at: string | null
          reoffered_for: string | null
          salary_max: number | null
          salary_min: number | null
          salary_text: string | null
          score: number | null
          score_reason: string | null
          scored_at: string | null
          send_hold: string | null
          send_hold_at: string | null
          skip_reason: string | null
          source: string | null
          status: string
          submit_confidence: string | null
          submitted_at: string | null
          tailored_at: string | null
          tailored_resume: string | null
          title: string
          updated_at: string | null
          url: string
          user_id: string
          archive_slim_due: boolean | null
          compact_kind: string | null
          full_description: string | null
          retention_prunable: boolean | null
        }
        ComputedFields:
          | "archive_slim_due"
          | "compact_kind"
          | "full_description"
          | "retention_prunable"
        Insert: {
          applied_at?: string | null
          apply_mode?: string | null
          apply_url?: string | null
          archive_ref?: number | null
          assess_reopened_at?: string | null
          ats?: string | null
          ats_gaps?: string[] | null
          ats_match?: number | null
          attempts?: number | null
          call_at?: string | null
          call_note?: string | null
          call_ref?: string | null
          call_state?: string | null
          company?: string | null
          confirm_state?: string | null
          confirmed_at?: string | null
          description?: string | null
          distance_miles?: number | null
          employment_type?: string[] | null
          fit_rank?: number | null
          found_at?: string | null
          help_reason?: string | null
          id?: string
          last_error?: string | null
          lat?: number | null
          location?: string | null
          lon?: number | null
          phone?: string | null
          posted_at?: string | null
          remote?: boolean | null
          reoffered_at?: string | null
          reoffered_for?: string | null
          salary_max?: number | null
          salary_min?: number | null
          salary_text?: string | null
          score?: number | null
          score_reason?: string | null
          scored_at?: string | null
          send_hold?: string | null
          send_hold_at?: string | null
          skip_reason?: string | null
          source?: string | null
          status?: string
          submit_confidence?: never
          submitted_at?: string | null
          tailored_at?: string | null
          tailored_resume?: string | null
          title: string
          updated_at?: string | null
          url: string
          user_id?: string
        }
        Update: {
          applied_at?: string | null
          apply_mode?: string | null
          apply_url?: string | null
          archive_ref?: number | null
          assess_reopened_at?: string | null
          ats?: string | null
          ats_gaps?: string[] | null
          ats_match?: number | null
          attempts?: number | null
          call_at?: string | null
          call_note?: string | null
          call_ref?: string | null
          call_state?: string | null
          company?: string | null
          confirm_state?: string | null
          confirmed_at?: string | null
          description?: string | null
          distance_miles?: number | null
          employment_type?: string[] | null
          fit_rank?: number | null
          found_at?: string | null
          help_reason?: string | null
          id?: string
          last_error?: string | null
          lat?: number | null
          location?: string | null
          lon?: number | null
          phone?: string | null
          posted_at?: string | null
          remote?: boolean | null
          reoffered_at?: string | null
          reoffered_for?: string | null
          salary_max?: number | null
          salary_min?: number | null
          salary_text?: string | null
          score?: number | null
          score_reason?: string | null
          scored_at?: string | null
          send_hold?: string | null
          send_hold_at?: string | null
          skip_reason?: string | null
          source?: string | null
          status?: string
          submit_confidence?: never
          submitted_at?: string | null
          tailored_at?: string | null
          tailored_resume?: string | null
          title?: string
          updated_at?: string | null
          url?: string
          user_id?: string
        }
        Relationships: []
      }
      member_setup: {
        Row: {
          intro_seen_at: string | null
          onboarding_completed_at: string | null
          onboarding_done: string[]
          onboarding_path: string | null
          onboarding_skipped: string[]
          onboarding_step: string | null
          onboarding_version: number
          roles: NonNullable<Json>
          roles_fingerprint: string | null
          roles_generated_at: string | null
          search_mode: string
          targeted_titles: string[] | null
          updated_at: string
          user_id: string
          written_titles: string[] | null
        }
        ComputedFields: never
        Insert: {
          intro_seen_at?: string | null
          onboarding_completed_at?: string | null
          onboarding_done?: string[]
          onboarding_path?: string | null
          onboarding_skipped?: string[]
          onboarding_step?: string | null
          onboarding_version?: number
          roles?: NonNullable<Json>
          roles_fingerprint?: string | null
          roles_generated_at?: string | null
          search_mode?: string
          targeted_titles?: string[] | null
          updated_at?: string
          user_id?: string
          written_titles?: string[] | null
        }
        Update: {
          intro_seen_at?: string | null
          onboarding_completed_at?: string | null
          onboarding_done?: string[]
          onboarding_path?: string | null
          onboarding_skipped?: string[]
          onboarding_step?: string | null
          onboarding_version?: number
          roles?: NonNullable<Json>
          roles_fingerprint?: string | null
          roles_generated_at?: string | null
          search_mode?: string
          targeted_titles?: string[] | null
          updated_at?: string
          user_id?: string
          written_titles?: string[] | null
        }
        Relationships: [
          {
            foreignKeyName: "member_setup_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profile"
            referencedColumns: ["user_id"]
          },
        ]
      }
      members: {
        Row: {
          created_at: string
          decided_at: string | null
          email: string
          full_name: string
          request_ref: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decided_at?: string | null
          email: string
          full_name?: string
          request_ref?: string | null
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          email?: string
          full_name?: string
          request_ref?: string | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      notice_prefs: {
        Row: {
          assessment_reminders: boolean
          immediate: boolean
          quiet_from: number | null
          quiet_to: number | null
          reminders: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assessment_reminders?: boolean
          immediate?: boolean
          quiet_from?: number | null
          quiet_to?: number | null
          reminders?: number
          updated_at?: string
          user_id?: string
        }
        Update: {
          assessment_reminders?: boolean
          immediate?: boolean
          quiet_from?: number | null
          quiet_to?: number | null
          reminders?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      outreach: {
        Row: {
          body: string | null
          company: string
          created_at: string
          found_on: string | null
          id: string
          job_id: string | null
          reason: string | null
          sent_at: string | null
          state: string
          subject: string | null
          to_addr: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          company: string
          created_at?: string
          found_on?: string | null
          id?: string
          job_id?: string | null
          reason?: string | null
          sent_at?: string | null
          state?: string
          subject?: string | null
          to_addr?: string | null
          user_id?: string
        }
        Update: {
          body?: string | null
          company?: string
          created_at?: string
          found_on?: string | null
          id?: string
          job_id?: string | null
          reason?: string | null
          sent_at?: string | null
          state?: string
          subject?: string | null
          to_addr?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "outreach_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outreach_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "v_apply_queue"
            referencedColumns: ["id"]
          },
        ]
      }
      panel_summary: {
        Row: {
          as_of: string
          body: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          as_of?: string
          body?: NonNullable<Json>
          user_id: string
        }
        Update: {
          as_of?: string
          body?: NonNullable<Json>
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "panel_summary_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profile"
            referencedColumns: ["user_id"]
          },
        ]
      }
      past_application_audit: {
        Row: {
          answers: NonNullable<Json>
          basis: string[]
          built_at: string
          company: string | null
          evidence: string
          facts: string[]
          job_id: string
          reviewed_at: string | null
          sent_at: string | null
          sent_state: string
          title: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answers?: NonNullable<Json>
          basis?: string[]
          built_at?: string
          company?: string | null
          evidence: string
          facts?: string[]
          job_id: string
          reviewed_at?: string | null
          sent_at?: string | null
          sent_state: string
          title?: string | null
          user_id?: string
        }
        Update: {
          answers?: NonNullable<Json>
          basis?: string[]
          built_at?: string
          company?: string | null
          evidence?: string
          facts?: string[]
          job_id?: string
          reviewed_at?: string | null
          sent_at?: string | null
          sent_state?: string
          title?: string | null
          user_id?: string
        }
        Relationships: []
      }
      posting_reconsiderations: {
        Row: {
          at: string
          before_help_reason: string | null
          before_note: string | null
          before_status: string | null
          confirmations_for_posting: number
          confirmations_from_employer: number
          id: string
          job_id: string
          submitted_at: string | null
          uncertain: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          before_help_reason?: string | null
          before_note?: string | null
          before_status?: string | null
          confirmations_for_posting?: number
          confirmations_from_employer?: number
          id?: string
          job_id: string
          submitted_at?: string | null
          uncertain: boolean
          user_id?: string
        }
        Update: {
          at?: string
          before_help_reason?: string | null
          before_note?: string | null
          before_status?: string | null
          confirmations_for_posting?: number
          confirmations_from_employer?: number
          id?: string
          job_id?: string
          submitted_at?: string | null
          uncertain?: boolean
          user_id?: string
        }
        Relationships: []
      }
      posting_seen: {
        Row: {
          seen_on: string
          url_hash: number
          user_id: string
          why: string
        }
        ComputedFields: never
        Insert: {
          seen_on?: string
          url_hash: number
          user_id?: string
          why: string
        }
        Update: {
          seen_on?: string
          url_hash?: number
          user_id?: string
          why?: string
        }
        Relationships: []
      }
      posting_texts: {
        Row: {
          description: string
          first_seen: string
          last_seen: string
          url_hash: number
        }
        ComputedFields: never
        Insert: {
          description: string
          first_seen?: string
          last_seen?: string
          url_hash: number
        }
        Update: {
          description?: string
          first_seen?: string
          last_seen?: string
          url_hash?: number
        }
        Relationships: []
      }
      profile: {
        Row: {
          account_recovery: boolean
          address: string | null
          ai_workloads: string[]
          assess_never_show: boolean
          auto_reply: boolean | null
          autopilot: boolean | null
          availability: string | null
          availability_slots: NonNullable<Json>
          calls_enabled: boolean
          calls_min_score: number
          calls_targets_only: boolean
          can_background_check: string | null
          citizenship: string | null
          city: string | null
          country: string | null
          create_accounts: boolean | null
          daily_summary: boolean | null
          date_of_birth: string | null
          default_withdrawn: NonNullable<Json>
          disability_status: string | null
          earliest_start: string | null
          education_level: string | null
          email: string | null
          facts_at: string | null
          follow_up: boolean | null
          full_name: string | null
          gender: string | null
          github_url: string | null
          health_notified_at: string | null
          health_state: string | null
          hispanic_latino: string | null
          home_city: string | null
          home_lat: number | null
          home_lon: number | null
          home_state: string | null
          id: number
          interview_holds: NonNullable<Json>
          linkedin_url: string | null
          needs_sponsorship: string | null
          notify_moments: boolean
          over_18: string | null
          phone: string | null
          portfolio_url: string | null
          postal_code: string | null
          preferred_name: string | null
          premium_cap_usd: number
          premium_model: string | null
          premium_price_in: number
          premium_price_out: number
          premium_scope: string
          race_ethnicity: string | null
          resume_error: string | null
          resume_file_name: string | null
          resume_file_path: string | null
          resume_mode: string
          resume_text: string | null
          resume_word_count: number | null
          salary_expectation: number | null
          salary_min: number | null
          standing_answers: Json | null
          state: string | null
          tailor_resumes: boolean
          target_role: string | null
          updated_at: string | null
          user_id: string
          veteran_status: string | null
          willing_to_relocate: string | null
          work_authorized: string | null
          work_availability: Json | null
          work_availability_at: string | null
          years_experience: string | null
        }
        ComputedFields: never
        Insert: {
          account_recovery?: boolean
          address?: string | null
          ai_workloads?: string[]
          assess_never_show?: boolean
          auto_reply?: boolean | null
          autopilot?: boolean | null
          availability?: string | null
          availability_slots?: NonNullable<Json>
          calls_enabled?: boolean
          calls_min_score?: number
          calls_targets_only?: boolean
          can_background_check?: string | null
          citizenship?: string | null
          city?: string | null
          country?: string | null
          create_accounts?: boolean | null
          daily_summary?: boolean | null
          date_of_birth?: string | null
          default_withdrawn?: NonNullable<Json>
          disability_status?: string | null
          earliest_start?: string | null
          education_level?: string | null
          email?: string | null
          facts_at?: string | null
          follow_up?: boolean | null
          full_name?: string | null
          gender?: string | null
          github_url?: string | null
          health_notified_at?: string | null
          health_state?: string | null
          hispanic_latino?: string | null
          home_city?: string | null
          home_lat?: number | null
          home_lon?: number | null
          home_state?: string | null
          id?: number
          interview_holds?: NonNullable<Json>
          linkedin_url?: string | null
          needs_sponsorship?: string | null
          notify_moments?: boolean
          over_18?: string | null
          phone?: string | null
          portfolio_url?: string | null
          postal_code?: string | null
          preferred_name?: string | null
          premium_cap_usd?: number
          premium_model?: string | null
          premium_price_in?: number
          premium_price_out?: number
          premium_scope?: string
          race_ethnicity?: string | null
          resume_error?: string | null
          resume_file_name?: string | null
          resume_file_path?: string | null
          resume_mode?: string
          resume_text?: string | null
          resume_word_count?: number | null
          salary_expectation?: number | null
          salary_min?: number | null
          standing_answers?: Json | null
          state?: string | null
          tailor_resumes?: boolean
          target_role?: string | null
          updated_at?: string | null
          user_id?: string
          veteran_status?: string | null
          willing_to_relocate?: string | null
          work_authorized?: string | null
          work_availability?: Json | null
          work_availability_at?: string | null
          years_experience?: string | null
        }
        Update: {
          account_recovery?: boolean
          address?: string | null
          ai_workloads?: string[]
          assess_never_show?: boolean
          auto_reply?: boolean | null
          autopilot?: boolean | null
          availability?: string | null
          availability_slots?: NonNullable<Json>
          calls_enabled?: boolean
          calls_min_score?: number
          calls_targets_only?: boolean
          can_background_check?: string | null
          citizenship?: string | null
          city?: string | null
          country?: string | null
          create_accounts?: boolean | null
          daily_summary?: boolean | null
          date_of_birth?: string | null
          default_withdrawn?: NonNullable<Json>
          disability_status?: string | null
          earliest_start?: string | null
          education_level?: string | null
          email?: string | null
          facts_at?: string | null
          follow_up?: boolean | null
          full_name?: string | null
          gender?: string | null
          github_url?: string | null
          health_notified_at?: string | null
          health_state?: string | null
          hispanic_latino?: string | null
          home_city?: string | null
          home_lat?: number | null
          home_lon?: number | null
          home_state?: string | null
          id?: number
          interview_holds?: NonNullable<Json>
          linkedin_url?: string | null
          needs_sponsorship?: string | null
          notify_moments?: boolean
          over_18?: string | null
          phone?: string | null
          portfolio_url?: string | null
          postal_code?: string | null
          preferred_name?: string | null
          premium_cap_usd?: number
          premium_model?: string | null
          premium_price_in?: number
          premium_price_out?: number
          premium_scope?: string
          race_ethnicity?: string | null
          resume_error?: string | null
          resume_file_name?: string | null
          resume_file_path?: string | null
          resume_mode?: string
          resume_text?: string | null
          resume_word_count?: number | null
          salary_expectation?: number | null
          salary_min?: number | null
          standing_answers?: Json | null
          state?: string | null
          tailor_resumes?: boolean
          target_role?: string | null
          updated_at?: string | null
          user_id?: string
          veteran_status?: string | null
          willing_to_relocate?: string | null
          work_authorized?: string | null
          work_availability?: Json | null
          work_availability_at?: string | null
          years_experience?: string | null
        }
        Relationships: []
      }
      question_key_memo: {
        Row: {
          at: string
          h: string
          k: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          h: string
          k: string
        }
        Update: {
          at?: string
          h?: string
          k?: string
        }
        Relationships: []
      }
      recruiter_intro_auth: {
        Row: {
          authorized_at: string
          draft_hash: string
          id: string
          recipient_domain: string
          revoked_at: string | null
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          authorized_at?: string
          draft_hash: string
          id?: string
          recipient_domain: string
          revoked_at?: string | null
          used_at?: string | null
          user_id?: string
        }
        Update: {
          authorized_at?: string
          draft_hash?: string
          id?: string
          recipient_domain?: string
          revoked_at?: string | null
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recruiter_intro_auth_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["user_id"]
          },
        ]
      }
      recruiter_visibility: {
        Row: {
          contact_opt_in: boolean
          enabled: boolean
          fields: NonNullable<Json>
          portfolio_url: string | null
          public_page: boolean
          published: Json | null
          published_at: string | null
          revoked_at: string | null
          slug: string | null
          talent_communities: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          contact_opt_in?: boolean
          enabled?: boolean
          fields?: NonNullable<Json>
          portfolio_url?: string | null
          public_page?: boolean
          published?: Json | null
          published_at?: string | null
          revoked_at?: string | null
          slug?: string | null
          talent_communities?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Update: {
          contact_opt_in?: boolean
          enabled?: boolean
          fields?: NonNullable<Json>
          portfolio_url?: string | null
          public_page?: boolean
          published?: Json | null
          published_at?: string | null
          revoked_at?: string | null
          slug?: string | null
          talent_communities?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recruiter_visibility_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profile"
            referencedColumns: ["user_id"]
          },
        ]
      }
      reply_switches: {
        Row: {
          acknowledge: boolean
          follow_up: boolean
          interview_details: boolean
          offer_details: boolean
          scheduling: boolean
          updated_at: string
          user_id: string
          verified_facts: boolean
        }
        ComputedFields: never
        Insert: {
          acknowledge?: boolean
          follow_up?: boolean
          interview_details?: boolean
          offer_details?: boolean
          scheduling?: boolean
          updated_at?: string
          user_id?: string
          verified_facts?: boolean
        }
        Update: {
          acknowledge?: boolean
          follow_up?: boolean
          interview_details?: boolean
          offer_details?: boolean
          scheduling?: boolean
          updated_at?: string
          user_id?: string
          verified_facts?: boolean
        }
        Relationships: []
      }
      resolve_passes: {
        Row: {
          at: string
          detail: NonNullable<Json>
          released: number
          remaining: NonNullable<Json>
          remaining_count: number
          requested_at: string | null
          resolved: number
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          detail?: NonNullable<Json>
          released?: number
          remaining?: NonNullable<Json>
          remaining_count?: number
          requested_at?: string | null
          resolved?: number
          source: string
          user_id?: string
        }
        Update: {
          at?: string
          detail?: NonNullable<Json>
          released?: number
          remaining?: NonNullable<Json>
          remaining_count?: number
          requested_at?: string | null
          resolved?: number
          source?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "resolve_passes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["user_id"]
          },
        ]
      }
      resume_submissions: {
        Row: {
          at: string
          body: string | null
          checks: NonNullable<Json>
          file_bytes: number | null
          file_kind: string
          file_sha256: string | null
          generator: string | null
          id: number
          job_id: string
          mode: string
          model_requests: number
          outcome: string | null
          pages: number | null
          text_sha256: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          body?: string | null
          checks?: NonNullable<Json>
          file_bytes?: number | null
          file_kind?: string
          file_sha256?: string | null
          generator?: string | null
          id?: never
          job_id: string
          mode: string
          model_requests?: number
          outcome?: string | null
          pages?: number | null
          text_sha256: string
          user_id?: string
        }
        Update: {
          at?: string
          body?: string | null
          checks?: NonNullable<Json>
          file_bytes?: number | null
          file_kind?: string
          file_sha256?: string | null
          generator?: string | null
          id?: never
          job_id?: string
          mode?: string
          model_requests?: number
          outcome?: string | null
          pages?: number | null
          text_sha256?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "resume_submissions_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resume_submissions_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "v_apply_queue"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resume_submissions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["user_id"]
          },
        ]
      }
      resume_usage: {
        Row: {
          at: string
          cost_usd: number
          id: number
          input_tokens: number
          job_id: string | null
          model: string
          output_tokens: number
          provider: string
          user_id: string
          workload: string | null
        }
        ComputedFields: never
        Insert: {
          at?: string
          cost_usd?: number
          id?: never
          input_tokens?: number
          job_id?: string | null
          model: string
          output_tokens?: number
          provider: string
          user_id?: string
          workload?: string | null
        }
        Update: {
          at?: string
          cost_usd?: number
          id?: never
          input_tokens?: number
          job_id?: string | null
          model?: string
          output_tokens?: number
          provider?: string
          user_id?: string
          workload?: string | null
        }
        Relationships: []
      }
      review_marks: {
        Row: {
          at: string
          item: string
          state: string
          user_id: string
          value: string | null
        }
        ComputedFields: never
        Insert: {
          at?: string
          item: string
          state: string
          user_id?: string
          value?: string | null
        }
        Update: {
          at?: string
          item?: string
          state?: string
          user_id?: string
          value?: string | null
        }
        Relationships: []
      }
      runs: {
        Row: {
          detail: Json | null
          ended_at: string | null
          errors: number | null
          found: number | null
          id: string
          kind: string
          message: string | null
          processed: number | null
          started_at: string | null
          status: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          detail?: Json | null
          ended_at?: string | null
          errors?: number | null
          found?: number | null
          id?: string
          kind: string
          message?: string | null
          processed?: number | null
          started_at?: string | null
          status?: string | null
          user_id?: string
        }
        Update: {
          detail?: Json | null
          ended_at?: string | null
          errors?: number | null
          found?: number | null
          id?: string
          kind?: string
          message?: string | null
          processed?: number | null
          started_at?: string | null
          status?: string | null
          user_id?: string
        }
        Relationships: []
      }
      scheduling_prefs: {
        Row: {
          book_from_links: boolean
          buffer_min: number
          days: string[]
          earliest_min: number
          latest_min: number
          max_per_day: number
          min_notice_hours: number
          timezone: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          book_from_links?: boolean
          buffer_min?: number
          days?: string[]
          earliest_min?: number
          latest_min?: number
          max_per_day?: number
          min_notice_hours?: number
          timezone?: string | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          book_from_links?: boolean
          buffer_min?: number
          days?: string[]
          earliest_min?: number
          latest_min?: number
          max_per_day?: number
          min_notice_hours?: number
          timezone?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      search_config: {
        Row: {
          auto_apply_score: number | null
          daily_cap: number | null
          employment_types: string[] | null
          employment_unknown: boolean
          exclude_companies: string[] | null
          exclude_titles: string[] | null
          id: number
          include_remote: boolean | null
          include_unknown_location: boolean | null
          locations: string[] | null
          no_go_patterns: string[] | null
          radius_miles: number | null
          remote_ok: boolean | null
          remote_only: boolean
          review_score: number | null
          salary_floor: number | null
          same_country_only: boolean
          same_state_only: boolean | null
          send_review: boolean | null
          sources: string[] | null
          titles: string[] | null
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auto_apply_score?: number | null
          daily_cap?: number | null
          employment_types?: string[] | null
          employment_unknown?: boolean
          exclude_companies?: string[] | null
          exclude_titles?: string[] | null
          id?: number
          include_remote?: boolean | null
          include_unknown_location?: boolean | null
          locations?: string[] | null
          no_go_patterns?: string[] | null
          radius_miles?: number | null
          remote_ok?: boolean | null
          remote_only?: boolean
          review_score?: number | null
          salary_floor?: number | null
          same_country_only?: boolean
          same_state_only?: boolean | null
          send_review?: boolean | null
          sources?: string[] | null
          titles?: string[] | null
          updated_at?: string | null
          user_id?: string
        }
        Update: {
          auto_apply_score?: number | null
          daily_cap?: number | null
          employment_types?: string[] | null
          employment_unknown?: boolean
          exclude_companies?: string[] | null
          exclude_titles?: string[] | null
          id?: number
          include_remote?: boolean | null
          include_unknown_location?: boolean | null
          locations?: string[] | null
          no_go_patterns?: string[] | null
          radius_miles?: number | null
          remote_ok?: boolean | null
          remote_only?: boolean
          review_score?: number | null
          salary_floor?: number | null
          same_country_only?: boolean
          same_state_only?: boolean | null
          send_review?: boolean | null
          sources?: string[] | null
          titles?: string[] | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      shared_intel: {
        Row: {
          key: string
          kind: string
          official: boolean
          quarantined: boolean
          sources: string[]
          updated_at: string
          value: string
        }
        ComputedFields: never
        Insert: {
          key: string
          kind: string
          official?: boolean
          quarantined?: boolean
          sources?: string[]
          updated_at?: string
          value: string
        }
        Update: {
          key?: string
          kind?: string
          official?: boolean
          quarantined?: boolean
          sources?: string[]
          updated_at?: string
          value?: string
        }
        Relationships: []
      }
      site_accounts: {
        Row: {
          created_at: string | null
          email: string
          host: string
          id: string
          job_id: string | null
          last_used_at: string | null
          note: string | null
          password: string
          session_state: Json | null
          session_updated_at: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          email: string
          host: string
          id?: string
          job_id?: string | null
          last_used_at?: string | null
          note?: string | null
          password: string
          session_state?: Json | null
          session_updated_at?: string | null
          status?: string
          user_id?: string
        }
        Update: {
          created_at?: string | null
          email?: string
          host?: string
          id?: string
          job_id?: string | null
          last_used_at?: string | null
          note?: string | null
          password?: string
          session_state?: Json | null
          session_updated_at?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "site_accounts_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "site_accounts_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "v_apply_queue"
            referencedColumns: ["id"]
          },
        ]
      }
      support_reports: {
        Row: {
          app_version: string | null
          created_at: string
          description: string
          diag: NonNullable<Json>
          id: string
          page: string | null
          screenshot_path: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          app_version?: string | null
          created_at?: string
          description: string
          diag?: NonNullable<Json>
          id?: string
          page?: string | null
          screenshot_path?: string | null
          status?: string
          user_id?: string
        }
        Update: {
          app_version?: string | null
          created_at?: string
          description?: string
          diag?: NonNullable<Json>
          id?: string
          page?: string | null
          screenshot_path?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_reports_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["user_id"]
          },
        ]
      }
      urgent_notices: {
        Row: {
          acted_at: string | null
          acted_how: string | null
          action: string
          asked: string
          due_at: string | null
          due_text: string | null
          email_state: string
          id: string
          job_id: string | null
          kind: string
          last_reminded_at: string | null
          link: string | null
          link_provider: string | null
          message_id: string
          mode: string
          noticed_at: string | null
          noticed_by: string | null
          received_at: string
          recorded_at: string
          reminders: number
          state: string
          thread_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          acted_at?: string | null
          acted_how?: string | null
          action?: string
          asked?: string
          due_at?: string | null
          due_text?: string | null
          email_state?: string
          id?: string
          job_id?: string | null
          kind: string
          last_reminded_at?: string | null
          link?: string | null
          link_provider?: string | null
          message_id: string
          mode?: string
          noticed_at?: string | null
          noticed_by?: string | null
          received_at: string
          recorded_at?: string
          reminders?: number
          state?: string
          thread_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          acted_at?: string | null
          acted_how?: string | null
          action?: string
          asked?: string
          due_at?: string | null
          due_text?: string | null
          email_state?: string
          id?: string
          job_id?: string | null
          kind?: string
          last_reminded_at?: string | null
          link?: string | null
          link_provider?: string | null
          message_id?: string
          mode?: string
          noticed_at?: string | null
          noticed_by?: string | null
          received_at?: string
          recorded_at?: string
          reminders?: number
          state?: string
          thread_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "urgent_notices_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "urgent_notices_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "v_apply_queue"
            referencedColumns: ["id"]
          },
        ]
      }
      user_keys: {
        Row: {
          anthropic_key: string | null
          gemini_key: string | null
          groq_key: string | null
          openai_key: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          anthropic_key?: string | null
          gemini_key?: string | null
          groq_key?: string | null
          openai_key?: string | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          anthropic_key?: string | null
          gemini_key?: string | null
          groq_key?: string | null
          openai_key?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      v_apply_queue: {
        Row: {
          apply_url: string | null
          ats: string | null
          company: string | null
          description: string | null
          id: string | null
          score: number | null
          tailored_resume: string | null
          title: string | null
          url: string | null
        }
        ComputedFields: never
        Insert: {
          apply_url?: string | null
          ats?: string | null
          company?: string | null
          description?: string | null
          id?: string | null
          score?: number | null
          tailored_resume?: string | null
          title?: string | null
          url?: string | null
        }
        Update: {
          apply_url?: string | null
          ats?: string | null
          company?: string | null
          description?: string | null
          id?: string | null
          score?: number | null
          tailored_resume?: string | null
          title?: string | null
          url?: string | null
        }
        Relationships: []
      }
      v_candidate_stats: {
        Row: {
          failed: number | null
          pending: number | null
          resolved: number | null
          skipped: number | null
          total: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_email_stats: {
        Row: {
          action_needed: number | null
          applications_confirmed: number | null
          applications_sent: number | null
          confirmations: number | null
          drafts_waiting: number | null
          interviews: number | null
          offers: number | null
          other: number | null
          received: number | null
          rejections: number | null
          replies_failed: number | null
          replies_sent: number | null
          unread: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_inbox: {
        Row: {
          category: string | null
          classify_why: string | null
          confidence: string | null
          from_addr: string | null
          id: string | null
          is_read: boolean | null
          job_company: string | null
          job_id: string | null
          job_status: string | null
          job_title: string | null
          message_id: string | null
          received_at: string | null
          replied_at: string | null
          reply_draft: string | null
          reply_error: string | null
          reply_state: string | null
          snippet: string | null
          subject: string | null
          thread_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "emails_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "emails_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "v_apply_queue"
            referencedColumns: ["id"]
          },
        ]
      }
      v_stats: {
        Row: {
          applied: number | null
          applied_today: number | null
          confirmed: number | null
          interviews: number | null
          needs_help: number | null
          new: number | null
          offers: number | null
          queued: number | null
          rejected: number | null
          remote_jobs: number | null
          review: number | null
          total: number | null
          within_25mi: number | null
          within_40mi: number | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      admin_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_reset_member: { Args: { p_user: string }; Returns: Json }
      admin_reset_workspace: { Args: { p_user: string }; Returns: string }
      age_from: { Args: { dob: string }; Returns: number }
      ap_trusted_writer: { Args: Record<PropertyKey, never>; Returns: boolean }
      app_uid: { Args: Record<PropertyKey, never>; Returns: string }
      app_uid_or_owner: { Args: Record<PropertyKey, never>; Returns: string }
      applications_today: { Args: Record<PropertyKey, never>; Returns: number }
      archive_apply: {
        Args: {
          max_rows?: number
          p_kind: string
          p_part: number
          p_period: string
          p_user: string
        }
        Returns: Json
      }
      archive_cut_check: { Args: { p_cut: Json }; Returns: undefined }
      archive_digest: {
        Args: { p_period: string; p_user: string }
        Returns: Json
      }
      archive_digest2: {
        Args: { p_cut: Json; p_kind: string; p_period: string; p_user: string }
        Returns: Json
      }
      archive_mail: {
        Args: { max_rows?: number; p_user?: string }
        Returns: number
      }
      archive_mail_due: {
        Args: {
          e: Omit<
            Database["public"]["Tables"]["emails"]["Row"],
            Database["public"]["Tables"]["emails"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      archive_name_pattern: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      archive_next_part: {
        Args: { p_kind: string; p_period: string; p_user: string }
        Returns: number
      }
      archive_object_path:
        | {
            Args: {
              p_kind: string
              p_part: number
              p_period: string
              p_user: string
            }
            Returns: string
          }
        | {
            Args: {
              p_codec: string
              p_kind: string
              p_part: number
              p_period: string
              p_user: string
            }
            Returns: string
          }
      archive_orphans: {
        Args: { p_dry?: boolean; p_max?: number }
        Returns: Json
      }
      archive_pack_lookup: { Args: { p_entries: string[] }; Returns: Json }
      archive_pack_orphans: {
        Args: { p_dry?: boolean; p_max?: number }
        Returns: Json
      }
      archive_pack_record: {
        Args: {
          p_bytes: number
          p_entries: string[]
          p_raw_bytes: number
          p_sha256: string
        }
        Returns: Json
      }
      archive_pack_secret: { Args: Record<PropertyKey, never>; Returns: string }
      archive_pack_shared: {
        Args: { p_urls: string[]; p_user: string }
        Returns: Json
      }
      archive_packs_check: { Args: { p_packs: string[] }; Returns: undefined }
      archive_path_locked: { Args: { p_path: string }; Returns: boolean }
      archive_period_bounds: {
        Args: { p_period: string }
        Returns: {
          hi: string
          lo: string
        }[]
      }
      archive_period_state: { Args: { p_period: string }; Returns: string }
      archive_plan: { Args: { p_user: string }; Returns: Json }
      archive_policy: { Args: Record<PropertyKey, never>; Returns: Json }
      archive_policy_for: { Args: { p_db_bytes: number }; Returns: Json }
      archive_record: {
        Args: {
          p_bytes: number
          p_digest: Json
          p_early?: boolean
          p_path: string
          p_period: string
          p_raw_bytes: number
          p_sha256: string
          p_user: string
        }
        Returns: number
      }
      archive_record2: {
        Args: {
          p_bytes: number
          p_codec?: string
          p_cut: Json
          p_digest: Json
          p_kind: string
          p_packs?: string[]
          p_path: string
          p_period: string
          p_raw_bytes: number
          p_sha256: string
          p_user: string
        }
        Returns: number
      }
      archive_remove: {
        Args: { max_rows?: number; p_period: string; p_user: string }
        Returns: Json
      }
      archive_report: { Args: { p_user?: string }; Returns: Json }
      archive_rows: {
        Args: {
          p_after?: string
          p_limit?: number
          p_period: string
          p_table: string
          p_user: string
        }
        Returns: Json
      }
      archive_rows2: {
        Args: {
          p_after?: string
          p_cut: Json
          p_kind: string
          p_limit?: number
          p_period: string
          p_table: string
          p_user: string
        }
        Returns: Json
      }
      archive_set: {
        Args: { p_period: string; p_user: string }
        Returns: {
          num: number
          tbl: string
          uid: string
        }[]
      }
      archive_set2: {
        Args: { p_cut: Json; p_kind: string; p_period: string; p_user: string }
        Returns: {
          at: string
          num: number
          tbl: string
          uid: string
          ver: string
        }[]
      }
      archive_sizes: {
        Args: Record<PropertyKey, never>
        Returns: {
          db_bytes: number
          store_bytes: number
        }[]
      }
      archive_slim: {
        Args: { max_rows?: number; p_user?: string }
        Returns: number
      }
      archive_slim_due: {
        Args: {
          j: Omit<
            Database["public"]["Tables"]["jobs"]["Row"],
            Database["public"]["Tables"]["jobs"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      audit_past_applications: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      begin_submit: {
        Args: { p_job: string; p_watched?: boolean }
        Returns: string
      }
      catalogue_sync: { Args: { p_user?: string }; Returns: number }
      claim_next_job: {
        Args: Record<PropertyKey, never>
        Returns: {
          apply_url: string
          ats: string
          company: string
          description: string
          id: string
          score: number
          tailored_resume: string
          title: string
          url: string
        }[]
      }
      compact_kind: {
        Args: {
          j: Omit<
            Database["public"]["Tables"]["jobs"]["Row"],
            Database["public"]["Tables"]["jobs"]["ComputedFields"]
          >
        }
        Returns: string
      }
      compact_kind_of: {
        Args: {
          applied_at: string
          attempts: number
          call_at: string
          call_state: string
          confirmed_at: string
          found_at: string
          help_reason: string
          job: string
          skip_reason: string
          status: string
          text_bytes: number
        }
        Returns: string
      }
      compact_postings: {
        Args: { max_rows?: number; step: string }
        Returns: Json
      }
      engine_members: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: {
          email: string
          user_id: string
        }[]
      }
      engine_owner: { Args: Record<PropertyKey, never>; Returns: string }
      ensure_workspace: { Args: Record<PropertyKey, never>; Returns: string }
      find_answer: {
        Args: { q: string }
        Returns: {
          answer: string
          confirmed: boolean
          similarity: number
        }[]
      }
      full_description: {
        Args: {
          j: Omit<
            Database["public"]["Tables"]["jobs"]["Row"],
            Database["public"]["Tables"]["jobs"]["ComputedFields"]
          >
        }
        Returns: string
      }
      is_active_member: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_app_owner: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_board_host: { Args: { h: string }; Returns: boolean }
      is_engine: { Args: Record<PropertyKey, never>; Returns: boolean }
      mail_reconcile: {
        Args: {
          p_job?: string
          p_kind: string
          p_message_id: string
          p_rule?: string
        }
        Returns: Json
      }
      mail_refile: {
        Args: {
          p_category: string
          p_evidence?: Json
          p_job: string
          p_message_id: string
        }
        Returns: Json
      }
      make_workspace: { Args: { p_user: string }; Returns: undefined }
      note_says_pressed: { Args: { note: string }; Returns: boolean }
      person_day_start: { Args: Record<PropertyKey, never>; Returns: string }
      person_statements: { Args: { uid: string }; Returns: Json }
      posting_texts_gc: {
        Args: { p_dry?: boolean; p_max?: number }
        Returns: Json
      }
      profile_held_facts: { Args: { uid: string }; Returns: string[] }
      profile_verified: {
        Args: { held?: string[]; uid: string }
        Returns: Json
      }
      question_age: { Args: { k: string }; Returns: number }
      question_compound: { Args: { k: string }; Returns: boolean }
      question_firm: { Args: { company: string }; Returns: string }
      question_for_person: { Args: { item: string }; Returns: boolean }
      question_key: { Args: { company?: string; q: string }; Returns: string }
      question_key_cached: {
        Args: { company?: string; q: string }
        Returns: string
      }
      question_key_matches: {
        Args: { cut: boolean; k: string; stop_key: string }
        Returns: boolean
      }
      question_other_country: { Args: { k: string }; Returns: boolean }
      question_person_only: {
        Args: { held: string[]; k: string }
        Returns: boolean
      }
      question_person_only_cached: {
        Args: { held: string[]; k: string }
        Returns: boolean
      }
      question_person_topic: { Args: { k: string }; Returns: boolean }
      question_profile_field: { Args: { k: string }; Returns: string }
      question_profile_field_cached: { Args: { k: string }; Returns: string }
      question_profile_field_named: { Args: { k: string }; Returns: string }
      question_settled_on_file: {
        Args: { field: string; k: string; p: Json }
        Returns: boolean
      }
      question_statement: { Args: { k: string }; Returns: string }
      question_statement_cached: { Args: { k: string }; Returns: string }
      question_stops: {
        Args: { note: string }
        Returns: {
          cut: boolean
          item: string
          n: number
        }[]
      }
      questionnaire_reconsider: {
        Args: { fields: string[]; said: string[]; uid: string }
        Returns: number
      }
      reconsider_posting: {
        Args: { p_confirm?: boolean; p_job: string }
        Returns: Json
      }
      request_access: { Args: { p_full_name?: string }; Returns: string }
      resume_names: {
        Args: { company: string; resume: string }
        Returns: boolean
      }
      retention_apply: {
        Args: { max_rows?: number; step: string }
        Returns: Json
      }
      retention_eligible: {
        Args: {
          j: Omit<
            Database["public"]["Tables"]["jobs"]["Row"],
            Database["public"]["Tables"]["jobs"]["ComputedFields"]
          >
          step: string
        }
        Returns: boolean
      }
      retention_prunable: {
        Args: {
          j: Omit<
            Database["public"]["Tables"]["jobs"]["Row"],
            Database["public"]["Tables"]["jobs"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      retention_unreferenced: { Args: { job: string }; Returns: boolean }
      retention_unreferenced_all: { Args: { job: string }; Returns: boolean }
      save_panel_summary: { Args: { p_body: Json }; Returns: boolean }
      schema_export: { Args: Record<PropertyKey, never>; Returns: Json }
      schema_report: { Args: Record<PropertyKey, never>; Returns: Json }
      set_fit_ranks: { Args: { p_ranks: Json }; Returns: number }
      shared_intel_get: {
        Args: { p_keys: string[]; p_kind: string }
        Returns: {
          key: string
          value: string
        }[]
      }
      shared_intel_note: {
        Args: {
          p_key: string
          p_kind: string
          p_source: string
          p_value: string
        }
        Returns: string
      }
      statement_settles: {
        Args: { company: string; id: string; resume: string; said: string }
        Returns: boolean
      }
      storage_detail: { Args: Record<PropertyKey, never>; Returns: Json }
      storage_report: { Args: Record<PropertyKey, never>; Returns: Json }
      storage_usage: { Args: Record<PropertyKey, never>; Returns: Json }
      text_stamps: {
        Args: { p_after?: string; p_remote?: boolean; p_statuses: string[] }
        Returns: {
          id: string
          stamp: string
        }[]
      }
      urgent_notices_live: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      url_fingerprint: { Args: { u: string }; Returns: number }
      us_state: { Args: { s: string }; Returns: boolean }
      workspaces_ready: { Args: Record<PropertyKey, never>; Returns: boolean }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
