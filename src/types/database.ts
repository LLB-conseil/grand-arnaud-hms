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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      ai_interactions: {
        Row: {
          answer_summary: string | null
          created_at: string
          id: string
          model: string | null
          question: string
          tools_called: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answer_summary?: string | null
          created_at?: string
          id?: string
          model?: string | null
          question: string
          tools_called?: NonNullable<Json>
          user_id: string
        }
        Update: {
          answer_summary?: string | null
          created_at?: string
          id?: string
          model?: string | null
          question?: string
          tools_called?: NonNullable<Json>
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_interactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          changed_keys: string[] | null
          context: NonNullable<Json>
          id: number
          new_data: Json | null
          occurred_at: string
          old_data: Json | null
          record_id: string | null
          table_name: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          changed_keys?: string[] | null
          context?: NonNullable<Json>
          id?: never
          new_data?: Json | null
          occurred_at?: string
          old_data?: Json | null
          record_id?: string | null
          table_name?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          changed_keys?: string[] | null
          context?: NonNullable<Json>
          id?: never
          new_data?: Json | null
          occurred_at?: string
          old_data?: Json | null
          record_id?: string | null
          table_name?: string | null
        }
        Relationships: []
      }
      automation_logs: {
        Row: {
          code: string
          details: Json | null
          error_message: string | null
          establishment_id: string | null
          finished_at: string | null
          id: number
          items: number
          started_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          code: string
          details?: Json | null
          error_message?: string | null
          establishment_id?: string | null
          finished_at?: string | null
          id?: never
          items?: number
          started_at?: string
          status: string
        }
        Update: {
          code?: string
          details?: Json | null
          error_message?: string | null
          establishment_id?: string | null
          finished_at?: string | null
          id?: never
          items?: number
          started_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "automation_logs_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_logs_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "automation_logs_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "automation_logs_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      automation_settings: {
        Row: {
          code: string
          enabled: boolean
          establishment_id: string
          label: string
          params: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          code: string
          enabled?: boolean
          establishment_id: string
          label: string
          params?: NonNullable<Json>
        }
        Update: {
          code?: string
          enabled?: boolean
          establishment_id?: string
          label?: string
          params?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "automation_settings_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_settings_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "automation_settings_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "automation_settings_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      budget_details: {
        Row: {
          establishment_id: string
          id: string
          imported_at: string
          line: string
          month: number | null
          section: string
          sort_order: number
          source: string
          unit: string
          value: number
          version: string
          year: number
        }
        ComputedFields: never
        Insert: {
          establishment_id: string
          id?: string
          imported_at?: string
          line: string
          month?: number | null
          section: string
          sort_order?: number
          source: string
          unit: string
          value: number
          version: string
          year: number
        }
        Update: {
          establishment_id?: string
          id?: string
          imported_at?: string
          line?: string
          month?: number | null
          section?: string
          sort_order?: number
          source?: string
          unit?: string
          value?: number
          version?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "budget_details_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_details_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "budget_details_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "budget_details_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      budget_months: {
        Row: {
          amount_ht: number
          budget_id: string
          month: number
        }
        ComputedFields: never
        Insert: {
          amount_ht: number
          budget_id: string
          month: number
        }
        Update: {
          amount_ht?: number
          budget_id?: string
          month?: number
        }
        Relationships: [
          {
            foreignKeyName: "budget_months_budget_id_fkey"
            columns: ["budget_id"]
            isOneToOne: false
            referencedRelation: "budgets"
            referencedColumns: ["id"]
          },
        ]
      }
      budgets: {
        Row: {
          annual_amount_ht: number
          establishment_id: string
          id: string
          label: string
          line_code: string
          line_kind: string
          notes: string | null
          reference_previous_year: number | null
          validated: boolean
          version: string
          year: number
        }
        ComputedFields: never
        Insert: {
          annual_amount_ht: number
          establishment_id: string
          id?: string
          label: string
          line_code: string
          line_kind: string
          notes?: string | null
          reference_previous_year?: number | null
          validated?: boolean
          version?: string
          year: number
        }
        Update: {
          annual_amount_ht?: number
          establishment_id?: string
          id?: string
          label?: string
          line_code?: string
          line_kind?: string
          notes?: string | null
          reference_previous_year?: number | null
          validated?: boolean
          version?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "budgets_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budgets_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "budgets_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "budgets_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      catalog_categories: {
        Row: {
          code: string
          establishment_id: string
          id: string
          name: string
          revenue_nature: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          code: string
          establishment_id: string
          id?: string
          name: string
          revenue_nature: string
          sort_order?: number
        }
        Update: {
          code?: string
          establishment_id?: string
          id?: string
          name?: string
          revenue_nature?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "catalog_categories_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "catalog_categories_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "catalog_categories_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "catalog_categories_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      catalog_items: {
        Row: {
          active: boolean
          category_id: string
          description: string | null
          establishment_id: string
          id: string
          internal_cost_ht: number | null
          name: string
          reference: string
          space_id: string | null
          unit: string
          vat_rate: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          category_id: string
          description?: string | null
          establishment_id: string
          id?: string
          internal_cost_ht?: number | null
          name: string
          reference: string
          space_id?: string | null
          unit?: string
          vat_rate: number
        }
        Update: {
          active?: boolean
          category_id?: string
          description?: string | null
          establishment_id?: string
          id?: string
          internal_cost_ht?: number | null
          name?: string
          reference?: string
          space_id?: string | null
          unit?: string
          vat_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "catalog_items_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "catalog_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "catalog_items_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "catalog_items_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "catalog_items_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "catalog_items_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "catalog_items_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "event_spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      catalog_prices: {
        Row: {
          id: string
          item_id: string
          price_ht: number
          price_list_id: string
          valid_from: string
          valid_to: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          item_id: string
          price_ht: number
          price_list_id: string
          valid_from?: string
          valid_to?: string | null
        }
        Update: {
          id?: string
          item_id?: string
          price_ht?: number
          price_list_id?: string
          valid_from?: string
          valid_to?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "catalog_prices_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "catalog_prices_price_list_id_fkey"
            columns: ["price_list_id"]
            isOneToOne: false
            referencedRelation: "price_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_checks: {
        Row: {
          channel_id: string
          checked_at: string
          checked_by: string | null
          id: number
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          checked_at?: string
          checked_by?: string | null
          id?: never
        }
        Update: {
          channel_id?: string
          checked_at?: string
          checked_by?: string | null
          id?: never
        }
        Relationships: [
          {
            foreignKeyName: "channel_checks_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "reservation_channels"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_connections: {
        Row: {
          channel_id: string
          created_at: string
          direction: string
          enabled: boolean
          establishment_id: string
          export_token: string | null
          id: string
          last_status: string | null
          last_sync_at: string | null
          method: string
          next_sync_at: string | null
          room_id: string | null
          secret_ref: string | null
          sync_interval_minutes: number
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          created_at?: string
          direction: string
          enabled?: boolean
          establishment_id: string
          export_token?: string | null
          id?: string
          last_status?: string | null
          last_sync_at?: string | null
          method: string
          next_sync_at?: string | null
          room_id?: string | null
          secret_ref?: string | null
          sync_interval_minutes?: number
        }
        Update: {
          channel_id?: string
          created_at?: string
          direction?: string
          enabled?: boolean
          establishment_id?: string
          export_token?: string | null
          id?: string
          last_status?: string | null
          last_sync_at?: string | null
          method?: string
          next_sync_at?: string | null
          room_id?: string | null
          secret_ref?: string | null
          sync_interval_minutes?: number
        }
        Relationships: [
          {
            foreignKeyName: "channel_connections_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "reservation_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_connections_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_connections_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "channel_connections_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "channel_connections_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "channel_connections_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_messages: {
        Row: {
          adults: number
          arrival_date: string
          cancellation_policy: string | null
          channel_id: string
          children: number
          created_at: string
          created_by: string | null
          departure_date: string
          email: string | null
          error_message: string | null
          establishment_id: string
          external_ref: string | null
          first_name: string | null
          id: string
          last_name: string
          notes: string | null
          payment_mode: string
          payment_terms: string | null
          phone: string | null
          processed_at: string | null
          reservation_id: string | null
          status: string
          total_ttc: number
        }
        ComputedFields: never
        Insert: {
          adults?: number
          arrival_date: string
          cancellation_policy?: string | null
          channel_id: string
          children?: number
          created_at?: string
          created_by?: string | null
          departure_date: string
          email?: string | null
          error_message?: string | null
          establishment_id: string
          external_ref?: string | null
          first_name?: string | null
          id?: string
          last_name: string
          notes?: string | null
          payment_mode?: string
          payment_terms?: string | null
          phone?: string | null
          processed_at?: string | null
          reservation_id?: string | null
          status?: string
          total_ttc?: number
        }
        Update: {
          adults?: number
          arrival_date?: string
          cancellation_policy?: string | null
          channel_id?: string
          children?: number
          created_at?: string
          created_by?: string | null
          departure_date?: string
          email?: string | null
          error_message?: string | null
          establishment_id?: string
          external_ref?: string | null
          first_name?: string | null
          id?: string
          last_name?: string
          notes?: string | null
          payment_mode?: string
          payment_terms?: string | null
          phone?: string | null
          processed_at?: string | null
          reservation_id?: string | null
          status?: string
          total_ttc?: number
        }
        Relationships: [
          {
            foreignKeyName: "channel_messages_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "reservation_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_messages_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_messages_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "channel_messages_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "channel_messages_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "channel_messages_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_messages_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "v_reservation_balance"
            referencedColumns: ["reservation_id"]
          },
          {
            foreignKeyName: "channel_messages_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["reservation_id"]
          },
        ]
      }
      channel_night_status: {
        Row: {
          channel_id: string
          confirmed_at: string
          confirmed_by: string | null
          reason: string
          stay_date: string
          units_open: number
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          confirmed_at?: string
          confirmed_by?: string | null
          reason: string
          stay_date: string
          units_open: number
        }
        Update: {
          channel_id?: string
          confirmed_at?: string
          confirmed_by?: string | null
          reason?: string
          stay_date?: string
          units_open?: number
        }
        Relationships: [
          {
            foreignKeyName: "channel_night_status_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "reservation_channels"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_rate_status: {
        Row: {
          channel_id: string
          closed: boolean
          closed_to_arrival: boolean
          closed_to_departure: boolean
          confirmed_at: string
          confirmed_by: string | null
          min_stay: number
          price_ttc: number
          room_type_id: string
          stay_date: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          closed?: boolean
          closed_to_arrival?: boolean
          closed_to_departure?: boolean
          confirmed_at?: string
          confirmed_by?: string | null
          min_stay?: number
          price_ttc: number
          room_type_id: string
          stay_date: string
        }
        Update: {
          channel_id?: string
          closed?: boolean
          closed_to_arrival?: boolean
          closed_to_departure?: boolean
          confirmed_at?: string
          confirmed_by?: string | null
          min_stay?: number
          price_ttc?: number
          room_type_id?: string
          stay_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_rate_status_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "reservation_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_rate_status_room_type_id_fkey"
            columns: ["room_type_id"]
            isOneToOne: false
            referencedRelation: "room_types"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_sync_logs: {
        Row: {
          cancelled_count: number | null
          conflicts: NonNullable<Json>
          connection_id: string
          created_count: number | null
          error_message: string | null
          events_read: number | null
          finished_at: string | null
          id: number
          started_at: string
          status: string
          updated_count: number | null
        }
        ComputedFields: never
        Insert: {
          cancelled_count?: number | null
          conflicts?: NonNullable<Json>
          connection_id: string
          created_count?: number | null
          error_message?: string | null
          events_read?: number | null
          finished_at?: string | null
          id?: never
          started_at?: string
          status: string
          updated_count?: number | null
        }
        Update: {
          cancelled_count?: number | null
          conflicts?: NonNullable<Json>
          connection_id?: string
          created_count?: number | null
          error_message?: string | null
          events_read?: number | null
          finished_at?: string | null
          id?: never
          started_at?: string
          status?: string
          updated_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "channel_sync_logs_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "channel_connections"
            referencedColumns: ["id"]
          },
        ]
      }
      companies: {
        Row: {
          address_line: string | null
          billing_email: string | null
          city: string | null
          country: string | null
          created_at: string
          establishment_id: string
          id: string
          kind: string
          name: string
          notes: string | null
          phone: string | null
          postal_code: string | null
          siret: string | null
          vat_number: string | null
          website: string | null
        }
        ComputedFields: never
        Insert: {
          address_line?: string | null
          billing_email?: string | null
          city?: string | null
          country?: string | null
          created_at?: string
          establishment_id: string
          id?: string
          kind?: string
          name: string
          notes?: string | null
          phone?: string | null
          postal_code?: string | null
          siret?: string | null
          vat_number?: string | null
          website?: string | null
        }
        Update: {
          address_line?: string | null
          billing_email?: string | null
          city?: string | null
          country?: string | null
          created_at?: string
          establishment_id?: string
          id?: string
          kind?: string
          name?: string
          notes?: string | null
          phone?: string | null
          postal_code?: string | null
          siret?: string | null
          vat_number?: string | null
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "companies_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "companies_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "companies_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "companies_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      competitor_rates: {
        Row: {
          competitor_id: string
          created_at: string
          created_by: string | null
          details: string | null
          id: string
          kind: string
          observed_on: string
          price_ttc: number
          source: string | null
          stay_date: string | null
        }
        ComputedFields: never
        Insert: {
          competitor_id: string
          created_at?: string
          created_by?: string | null
          details?: string | null
          id?: string
          kind?: string
          observed_on?: string
          price_ttc: number
          source?: string | null
          stay_date?: string | null
        }
        Update: {
          competitor_id?: string
          created_at?: string
          created_by?: string | null
          details?: string | null
          id?: string
          kind?: string
          observed_on?: string
          price_ttc?: number
          source?: string | null
          stay_date?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "competitor_rates_competitor_id_fkey"
            columns: ["competitor_id"]
            isOneToOne: false
            referencedRelation: "competitors"
            referencedColumns: ["id"]
          },
        ]
      }
      competitors: {
        Row: {
          active: boolean
          booking_url: string | null
          capacity_seated: number | null
          created_at: string
          establishment_id: string
          id: string
          name: string
          notes: string | null
          rooms: number | null
          segment: string
          sort_order: number
          town: string | null
          website_url: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          booking_url?: string | null
          capacity_seated?: number | null
          created_at?: string
          establishment_id: string
          id?: string
          name: string
          notes?: string | null
          rooms?: number | null
          segment?: string
          sort_order?: number
          town?: string | null
          website_url?: string | null
        }
        Update: {
          active?: boolean
          booking_url?: string | null
          capacity_seated?: number | null
          created_at?: string
          establishment_id?: string
          id?: string
          name?: string
          notes?: string | null
          rooms?: number | null
          segment?: string
          sort_order?: number
          town?: string | null
          website_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "competitors_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competitors_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "competitors_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "competitors_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      contacts: {
        Row: {
          address_line: string | null
          anonymized_at: string | null
          category: Database["public"]["Enums"]["contact_category"]
          city: string | null
          company_id: string | null
          created_at: string
          email: string | null
          establishment_id: string
          first_name: string | null
          guest_id: string | null
          id: string
          job_title: string | null
          last_name: string
          marketing_consent: boolean
          partner_first_name: string | null
          partner_last_name: string | null
          phone: string | null
          postal_code: string | null
          processing_restricted: boolean
          source: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address_line?: string | null
          anonymized_at?: string | null
          category: Database["public"]["Enums"]["contact_category"]
          city?: string | null
          company_id?: string | null
          created_at?: string
          email?: string | null
          establishment_id: string
          first_name?: string | null
          guest_id?: string | null
          id?: string
          job_title?: string | null
          last_name: string
          marketing_consent?: boolean
          partner_first_name?: string | null
          partner_last_name?: string | null
          phone?: string | null
          postal_code?: string | null
          processing_restricted?: boolean
          source?: string | null
          updated_at?: string
        }
        Update: {
          address_line?: string | null
          anonymized_at?: string | null
          category?: Database["public"]["Enums"]["contact_category"]
          city?: string | null
          company_id?: string | null
          created_at?: string
          email?: string | null
          establishment_id?: string
          first_name?: string | null
          guest_id?: string | null
          id?: string
          job_title?: string | null
          last_name?: string
          marketing_consent?: boolean
          partner_first_name?: string | null
          partner_last_name?: string | null
          phone?: string | null
          postal_code?: string | null
          processing_restricted?: boolean
          source?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contacts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contacts_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contacts_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "contacts_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "contacts_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "contacts_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contacts_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["guest_id"]
          },
        ]
      }
      contracts: {
        Row: {
          body_snapshot: string | null
          created_at: string
          establishment_id: string
          event_id: string
          id: string
          number: string | null
          pdf_path: string | null
          quote_id: string | null
          sent_at: string | null
          signature_provider: string | null
          signature_ref: string | null
          signed_at: string | null
          status: string
          template_code: string
        }
        ComputedFields: never
        Insert: {
          body_snapshot?: string | null
          created_at?: string
          establishment_id: string
          event_id: string
          id?: string
          number?: string | null
          pdf_path?: string | null
          quote_id?: string | null
          sent_at?: string | null
          signature_provider?: string | null
          signature_ref?: string | null
          signed_at?: string | null
          status?: string
          template_code: string
        }
        Update: {
          body_snapshot?: string | null
          created_at?: string
          establishment_id?: string
          event_id?: string
          id?: string
          number?: string | null
          pdf_path?: string | null
          quote_id?: string | null
          sent_at?: string | null
          signature_provider?: string | null
          signature_ref?: string | null
          signed_at?: string | null
          status?: string
          template_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "contracts_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "contracts_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "contracts_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "contracts_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "v_event_balance"
            referencedColumns: ["event_id"]
          },
          {
            foreignKeyName: "contracts_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      day_closures: {
        Row: {
          automatic: boolean
          business_date: string
          card_expected: number
          card_gap: number | null
          card_terminal: number | null
          cash_counted: number | null
          cash_expected: number
          cash_float: number | null
          cash_gap: number | null
          checks: NonNullable<Json>
          closed_at: string
          closed_by: string | null
          establishment_id: string
          id: string
          notes: string | null
          reopen_reason: string | null
          reopened_at: string | null
          reopened_by: string | null
          report: NonNullable<Json>
          status: string
        }
        ComputedFields: never
        Insert: {
          automatic?: boolean
          business_date: string
          card_expected?: number
          card_gap?: number | null
          card_terminal?: number | null
          cash_counted?: number | null
          cash_expected?: number
          cash_float?: number | null
          cash_gap?: number | null
          checks?: NonNullable<Json>
          closed_at?: string
          closed_by?: string | null
          establishment_id: string
          id?: string
          notes?: string | null
          reopen_reason?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          report: NonNullable<Json>
          status?: string
        }
        Update: {
          automatic?: boolean
          business_date?: string
          card_expected?: number
          card_gap?: number | null
          card_terminal?: number | null
          cash_counted?: number | null
          cash_expected?: number
          cash_float?: number | null
          cash_gap?: number | null
          checks?: NonNullable<Json>
          closed_at?: string
          closed_by?: string | null
          establishment_id?: string
          id?: string
          notes?: string | null
          reopen_reason?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          report?: NonNullable<Json>
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "day_closures_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "day_closures_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "day_closures_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "day_closures_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      document_counters: {
        Row: {
          establishment_id: string
          last_value: number
          series: string
          year: number
        }
        ComputedFields: never
        Insert: {
          establishment_id: string
          last_value?: number
          series: string
          year: number
        }
        Update: {
          establishment_id?: string
          last_value?: number
          series?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "document_counters_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_counters_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "document_counters_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "document_counters_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      email_messages: {
        Row: {
          body: string
          cc: string[]
          contact_id: string | null
          created_at: string
          error: string | null
          establishment_id: string
          finished_at: string | null
          id: string
          kind: string
          quote_id: string | null
          recipients: string[]
          sender: string
          sent_by: string | null
          status: string
          subject: string
        }
        ComputedFields: never
        Insert: {
          body: string
          cc?: string[]
          contact_id?: string | null
          created_at?: string
          error?: string | null
          establishment_id: string
          finished_at?: string | null
          id?: string
          kind: string
          quote_id?: string | null
          recipients: string[]
          sender: string
          sent_by?: string | null
          status?: string
          subject: string
        }
        Update: {
          body?: string
          cc?: string[]
          contact_id?: string | null
          created_at?: string
          error?: string | null
          establishment_id?: string
          finished_at?: string | null
          id?: string
          kind?: string
          quote_id?: string | null
          recipients?: string[]
          sender?: string
          sent_by?: string | null
          status?: string
          subject?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_messages_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_messages_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_messages_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "email_messages_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "email_messages_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "email_messages_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_messages_sent_by_fkey"
            columns: ["sent_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      equipment: {
        Row: {
          brand: string | null
          establishment_id: string
          id: string
          installed_on: string | null
          name: string
          notes: string | null
          room_id: string | null
          serial_number: string | null
          zone: string | null
        }
        ComputedFields: never
        Insert: {
          brand?: string | null
          establishment_id: string
          id?: string
          installed_on?: string | null
          name: string
          notes?: string | null
          room_id?: string | null
          serial_number?: string | null
          zone?: string | null
        }
        Update: {
          brand?: string | null
          establishment_id?: string
          id?: string
          installed_on?: string | null
          name?: string
          notes?: string | null
          room_id?: string | null
          serial_number?: string | null
          zone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "equipment_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "equipment_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "equipment_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "equipment_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "equipment_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      establishments: {
        Row: {
          address_line: string | null
          city: string | null
          country: string
          created_at: string
          currency: string
          email: string | null
          id: string
          invoice_legal_mentions: string | null
          legal_name: string | null
          logo_path: string | null
          name: string
          phone: string | null
          postal_code: string | null
          siret: string | null
          timezone: string
          updated_at: string
          vat_number: string | null
          vat_on_debits: boolean
          website: string | null
        }
        ComputedFields: never
        Insert: {
          address_line?: string | null
          city?: string | null
          country?: string
          created_at?: string
          currency?: string
          email?: string | null
          id?: string
          invoice_legal_mentions?: string | null
          legal_name?: string | null
          logo_path?: string | null
          name: string
          phone?: string | null
          postal_code?: string | null
          siret?: string | null
          timezone?: string
          updated_at?: string
          vat_number?: string | null
          vat_on_debits?: boolean
          website?: string | null
        }
        Update: {
          address_line?: string | null
          city?: string | null
          country?: string
          created_at?: string
          currency?: string
          email?: string | null
          id?: string
          invoice_legal_mentions?: string | null
          legal_name?: string | null
          logo_path?: string | null
          name?: string
          phone?: string | null
          postal_code?: string | null
          siret?: string | null
          timezone?: string
          updated_at?: string
          vat_number?: string | null
          vat_on_debits?: boolean
          website?: string | null
        }
        Relationships: []
      }
      event_costs: {
        Row: {
          amount_ht: number
          created_at: string
          created_by: string | null
          event_id: string
          id: string
          kind: string
          label: string
        }
        ComputedFields: never
        Insert: {
          amount_ht: number
          created_at?: string
          created_by?: string | null
          event_id: string
          id?: string
          kind: string
          label: string
        }
        Update: {
          amount_ht?: number
          created_at?: string
          created_by?: string | null
          event_id?: string
          id?: string
          kind?: string
          label?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_costs_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_costs_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "v_event_balance"
            referencedColumns: ["event_id"]
          },
        ]
      }
      event_documents: {
        Row: {
          event_id: string
          id: string
          kind: string
          storage_path: string
          title: string
          uploaded_at: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          event_id: string
          id?: string
          kind: string
          storage_path: string
          title: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Update: {
          event_id?: string
          id?: string
          kind?: string
          storage_path?: string
          title?: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "event_documents_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_documents_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "v_event_balance"
            referencedColumns: ["event_id"]
          },
          {
            foreignKeyName: "event_documents_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      event_function_sheets: {
        Row: {
          changes_summary: string | null
          content: NonNullable<Json>
          event_id: string
          generated_at: string
          generated_by: string | null
          id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          changes_summary?: string | null
          content: NonNullable<Json>
          event_id: string
          generated_at?: string
          generated_by?: string | null
          id?: string
          version: number
        }
        Update: {
          changes_summary?: string | null
          content?: NonNullable<Json>
          event_id?: string
          generated_at?: string
          generated_by?: string | null
          id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "event_function_sheets_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_function_sheets_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "v_event_balance"
            referencedColumns: ["event_id"]
          },
        ]
      }
      event_services: {
        Row: {
          event_id: string
          id: string
          item_id: string | null
          label: string
          nature: Database["public"]["Enums"]["revenue_nature"] | null
          notes: string | null
          quantity: number
          service_date: string | null
          service_time: string | null
          sort_order: number
          unit_price_ht: number
          vat_rate: number
        }
        ComputedFields: never
        Insert: {
          event_id: string
          id?: string
          item_id?: string | null
          label: string
          nature?: Database["public"]["Enums"]["revenue_nature"] | null
          notes?: string | null
          quantity?: number
          service_date?: string | null
          service_time?: string | null
          sort_order?: number
          unit_price_ht: number
          vat_rate: number
        }
        Update: {
          event_id?: string
          id?: string
          item_id?: string | null
          label?: string
          nature?: Database["public"]["Enums"]["revenue_nature"] | null
          notes?: string | null
          quantity?: number
          service_date?: string | null
          service_time?: string | null
          sort_order?: number
          unit_price_ht?: number
          vat_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "event_services_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_services_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "v_event_balance"
            referencedColumns: ["event_id"]
          },
          {
            foreignKeyName: "event_services_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "catalog_items"
            referencedColumns: ["id"]
          },
        ]
      }
      event_space_bookings: {
        Row: {
          attendees: number | null
          event_id: string | null
          firm: boolean
          id: string
          layout: string | null
          notes: string | null
          slot: unknown
          space_id: string
          usage: string
        }
        ComputedFields: never
        Insert: {
          attendees?: number | null
          event_id?: string | null
          firm?: boolean
          id?: string
          layout?: string | null
          notes?: string | null
          slot: unknown
          space_id: string
          usage?: string
        }
        Update: {
          attendees?: number | null
          event_id?: string | null
          firm?: boolean
          id?: string
          layout?: string | null
          notes?: string | null
          slot?: unknown
          space_id?: string
          usage?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_space_bookings_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_space_bookings_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "v_event_balance"
            referencedColumns: ["event_id"]
          },
          {
            foreignKeyName: "event_space_bookings_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "event_spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      event_spaces: {
        Row: {
          active: boolean
          capacities: NonNullable<Json>
          constraints: string | null
          description: string | null
          equipment: string[]
          establishment_id: string
          id: string
          indoor: boolean | null
          name: string
          photo_paths: string[]
          sort_order: number
          surface_m2: number | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          capacities?: NonNullable<Json>
          constraints?: string | null
          description?: string | null
          equipment?: string[]
          establishment_id: string
          id?: string
          indoor?: boolean | null
          name: string
          photo_paths?: string[]
          sort_order?: number
          surface_m2?: number | null
        }
        Update: {
          active?: boolean
          capacities?: NonNullable<Json>
          constraints?: string | null
          description?: string | null
          equipment?: string[]
          establishment_id?: string
          id?: string
          indoor?: boolean | null
          name?: string
          photo_paths?: string[]
          sort_order?: number
          surface_m2?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "event_spaces_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_spaces_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "event_spaces_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "event_spaces_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      event_suppliers: {
        Row: {
          amount_ht: number | null
          arrival_time: string | null
          billed_to: string | null
          event_id: string
          id: string
          notes: string | null
          role: string | null
          supplier_id: string
        }
        ComputedFields: never
        Insert: {
          amount_ht?: number | null
          arrival_time?: string | null
          billed_to?: string | null
          event_id: string
          id?: string
          notes?: string | null
          role?: string | null
          supplier_id: string
        }
        Update: {
          amount_ht?: number | null
          arrival_time?: string | null
          billed_to?: string | null
          event_id?: string
          id?: string
          notes?: string | null
          role?: string | null
          supplier_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_suppliers_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_suppliers_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "v_event_balance"
            referencedColumns: ["event_id"]
          },
          {
            foreignKeyName: "event_suppliers_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      event_tasks: {
        Row: {
          assigned_role: Database["public"]["Enums"]["app_role"] | null
          assigned_to: string | null
          auto_generated: boolean
          created_at: string
          done_at: string | null
          due_at: string | null
          event_id: string
          id: string
          kind: string
          label: string
          status: Database["public"]["Enums"]["task_status"]
        }
        ComputedFields: never
        Insert: {
          assigned_role?: Database["public"]["Enums"]["app_role"] | null
          assigned_to?: string | null
          auto_generated?: boolean
          created_at?: string
          done_at?: string | null
          due_at?: string | null
          event_id: string
          id?: string
          kind?: string
          label: string
          status?: Database["public"]["Enums"]["task_status"]
        }
        Update: {
          assigned_role?: Database["public"]["Enums"]["app_role"] | null
          assigned_to?: string | null
          auto_generated?: boolean
          created_at?: string
          done_at?: string | null
          due_at?: string | null
          event_id?: string
          id?: string
          kind?: string
          label?: string
          status?: Database["public"]["Enums"]["task_status"]
        }
        Relationships: [
          {
            foreignKeyName: "event_tasks_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_tasks_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_tasks_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "v_event_balance"
            referencedColumns: ["event_id"]
          },
        ]
      }
      event_types: {
        Row: {
          activity: string
          code: string
          default_checklist: NonNullable<Json>
          establishment_id: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          activity: string
          code: string
          default_checklist?: NonNullable<Json>
          establishment_id: string
          id?: string
          name: string
        }
        Update: {
          activity?: string
          code?: string
          default_checklist?: NonNullable<Json>
          establishment_id?: string
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_types_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_types_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "event_types_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "event_types_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      events: {
        Row: {
          beds_needed: number | null
          budget: number | null
          company_id: string | null
          contact_id: string
          created_at: string
          day_of_info: string | null
          days_count: number | null
          details: NonNullable<Json>
          end_at: string
          establishment_id: string
          event_type_id: string
          guests_count: number | null
          id: string
          internal_notes: string | null
          lead_id: string | null
          option_expires_at: string | null
          owner_id: string | null
          reference: string
          seminar_format: string | null
          setup_start_at: string | null
          start_at: string
          status: Database["public"]["Enums"]["event_status"]
          teardown_end_at: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          beds_needed?: number | null
          budget?: number | null
          company_id?: string | null
          contact_id: string
          created_at?: string
          day_of_info?: string | null
          days_count?: number | null
          details?: NonNullable<Json>
          end_at: string
          establishment_id: string
          event_type_id: string
          guests_count?: number | null
          id?: string
          internal_notes?: string | null
          lead_id?: string | null
          option_expires_at?: string | null
          owner_id?: string | null
          reference: string
          seminar_format?: string | null
          setup_start_at?: string | null
          start_at: string
          status?: Database["public"]["Enums"]["event_status"]
          teardown_end_at?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          beds_needed?: number | null
          budget?: number | null
          company_id?: string | null
          contact_id?: string
          created_at?: string
          day_of_info?: string | null
          days_count?: number | null
          details?: NonNullable<Json>
          end_at?: string
          establishment_id?: string
          event_type_id?: string
          guests_count?: number | null
          id?: string
          internal_notes?: string | null
          lead_id?: string | null
          option_expires_at?: string | null
          owner_id?: string | null
          reference?: string
          seminar_format?: string | null
          setup_start_at?: string | null
          start_at?: string
          status?: Database["public"]["Enums"]["event_status"]
          teardown_end_at?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "events_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "events_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "events_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "events_event_type_id_fkey"
            columns: ["event_type_id"]
            isOneToOne: false
            referencedRelation: "event_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      expense_categories: {
        Row: {
          active: boolean
          activity: Database["public"]["Enums"]["revenue_activity"] | null
          alert_monthly_threshold: number | null
          axis: string | null
          behavior: string
          code: string
          controllable: boolean
          establishment_id: string
          id: string
          name: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          activity?: Database["public"]["Enums"]["revenue_activity"] | null
          alert_monthly_threshold?: number | null
          axis?: string | null
          behavior: string
          code: string
          controllable?: boolean
          establishment_id: string
          id?: string
          name: string
          sort_order?: number
        }
        Update: {
          active?: boolean
          activity?: Database["public"]["Enums"]["revenue_activity"] | null
          alert_monthly_threshold?: number | null
          axis?: string | null
          behavior?: string
          code?: string
          controllable?: boolean
          establishment_id?: string
          id?: string
          name?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "expense_categories_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expense_categories_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "expense_categories_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "expense_categories_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      expense_months: {
        Row: {
          done_at: string
          done_by: string | null
          establishment_id: string
          month: string
        }
        ComputedFields: never
        Insert: {
          done_at?: string
          done_by?: string | null
          establishment_id: string
          month: string
        }
        Update: {
          done_at?: string
          done_by?: string | null
          establishment_id?: string
          month?: string
        }
        Relationships: [
          {
            foreignKeyName: "expense_months_done_by_fkey"
            columns: ["done_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expense_months_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expense_months_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "expense_months_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "expense_months_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      external_bookings: {
        Row: {
          conflict: boolean
          connection_id: string
          end_date: string
          external_uid: string
          id: string
          last_seen_at: string
          raw_summary: string | null
          removed_at: string | null
          reservation_id: string | null
          start_date: string
        }
        ComputedFields: never
        Insert: {
          conflict?: boolean
          connection_id: string
          end_date: string
          external_uid: string
          id?: string
          last_seen_at?: string
          raw_summary?: string | null
          removed_at?: string | null
          reservation_id?: string | null
          start_date: string
        }
        Update: {
          conflict?: boolean
          connection_id?: string
          end_date?: string
          external_uid?: string
          id?: string
          last_seen_at?: string
          raw_summary?: string | null
          removed_at?: string | null
          reservation_id?: string | null
          start_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "external_bookings_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "channel_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "external_bookings_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "external_bookings_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "v_reservation_balance"
            referencedColumns: ["reservation_id"]
          },
          {
            foreignKeyName: "external_bookings_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["reservation_id"]
          },
        ]
      }
      financial_entries: {
        Row: {
          activity: Database["public"]["Enums"]["revenue_activity"] | null
          amount_ht: number
          category_id: string | null
          created_at: string
          created_by: string | null
          direction: string
          establishment_id: string
          id: string
          label: string
          month: string
          monthly_grid: boolean
          recurring: boolean
          revenue_nature: Database["public"]["Enums"]["revenue_nature"] | null
        }
        ComputedFields: never
        Insert: {
          activity?: Database["public"]["Enums"]["revenue_activity"] | null
          amount_ht: number
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          direction: string
          establishment_id: string
          id?: string
          label: string
          month: string
          monthly_grid?: boolean
          recurring?: boolean
          revenue_nature?: Database["public"]["Enums"]["revenue_nature"] | null
        }
        Update: {
          activity?: Database["public"]["Enums"]["revenue_activity"] | null
          amount_ht?: number
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          direction?: string
          establishment_id?: string
          id?: string
          label?: string
          month?: string
          monthly_grid?: boolean
          recurring?: boolean
          revenue_nature?: Database["public"]["Enums"]["revenue_nature"] | null
        }
        Relationships: [
          {
            foreignKeyName: "financial_entries_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "expense_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_entries_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_entries_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_entries_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "financial_entries_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "financial_entries_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      groups: {
        Row: {
          arrival_date: string
          code: string
          created_at: string
          cutoff_date: string | null
          departure_date: string
          establishment_id: string
          event_id: string | null
          id: string
          name: string
          negotiated_rate_ttc: number | null
          notes: string | null
          participants: number | null
          rate_plan_id: string | null
          rooms_blocked: number
          status: Database["public"]["Enums"]["group_status"]
        }
        ComputedFields: never
        Insert: {
          arrival_date: string
          code: string
          created_at?: string
          cutoff_date?: string | null
          departure_date: string
          establishment_id: string
          event_id?: string | null
          id?: string
          name: string
          negotiated_rate_ttc?: number | null
          notes?: string | null
          participants?: number | null
          rate_plan_id?: string | null
          rooms_blocked?: number
          status?: Database["public"]["Enums"]["group_status"]
        }
        Update: {
          arrival_date?: string
          code?: string
          created_at?: string
          cutoff_date?: string | null
          departure_date?: string
          establishment_id?: string
          event_id?: string | null
          id?: string
          name?: string
          negotiated_rate_ttc?: number | null
          notes?: string | null
          participants?: number | null
          rate_plan_id?: string | null
          rooms_blocked?: number
          status?: Database["public"]["Enums"]["group_status"]
        }
        Relationships: [
          {
            foreignKeyName: "groups_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "groups_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "groups_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "groups_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "groups_event_fk"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "groups_event_fk"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "v_event_balance"
            referencedColumns: ["event_id"]
          },
          {
            foreignKeyName: "groups_rate_plan_id_fkey"
            columns: ["rate_plan_id"]
            isOneToOne: false
            referencedRelation: "rate_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      guest_internal_notes: {
        Row: {
          created_at: string
          created_by: string | null
          guest_id: string
          id: string
          note: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          guest_id: string
          id?: string
          note: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          guest_id?: string
          id?: string
          note?: string
        }
        Relationships: [
          {
            foreignKeyName: "guest_internal_notes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guest_internal_notes_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guest_internal_notes_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["guest_id"]
          },
        ]
      }
      guest_preferences: {
        Row: {
          category: string
          created_at: string
          guest_id: string
          id: string
          value: string
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string
          guest_id: string
          id?: string
          value: string
        }
        Update: {
          category?: string
          created_at?: string
          guest_id?: string
          id?: string
          value?: string
        }
        Relationships: [
          {
            foreignKeyName: "guest_preferences_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guest_preferences_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["guest_id"]
          },
        ]
      }
      guests: {
        Row: {
          address_line: string | null
          anonymized_at: string | null
          city: string | null
          company_id: string | null
          country: string | null
          created_at: string
          email: string | null
          establishment_id: string
          first_name: string | null
          id: string
          language: string | null
          last_name: string
          marketing_consent: boolean
          marketing_consent_at: string | null
          phone: string | null
          postal_code: string | null
          processing_restricted: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address_line?: string | null
          anonymized_at?: string | null
          city?: string | null
          company_id?: string | null
          country?: string | null
          created_at?: string
          email?: string | null
          establishment_id: string
          first_name?: string | null
          id?: string
          language?: string | null
          last_name: string
          marketing_consent?: boolean
          marketing_consent_at?: string | null
          phone?: string | null
          postal_code?: string | null
          processing_restricted?: boolean
          updated_at?: string
        }
        Update: {
          address_line?: string | null
          anonymized_at?: string | null
          city?: string | null
          company_id?: string | null
          country?: string | null
          created_at?: string
          email?: string | null
          establishment_id?: string
          first_name?: string | null
          id?: string
          language?: string | null
          last_name?: string
          marketing_consent?: boolean
          marketing_consent_at?: string | null
          phone?: string | null
          postal_code?: string | null
          processing_restricted?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "guests_company_fk"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guests_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guests_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "guests_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "guests_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      historical_performance: {
        Row: {
          establishment_id: string
          room_revenue_ht: number
          rooms_available: number
          rooms_sold: number
          source: string
          stay_date: string
        }
        ComputedFields: never
        Insert: {
          establishment_id: string
          room_revenue_ht: number
          rooms_available: number
          rooms_sold: number
          source?: string
          stay_date: string
        }
        Update: {
          establishment_id?: string
          room_revenue_ht?: number
          rooms_available?: number
          rooms_sold?: number
          source?: string
          stay_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "historical_performance_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "historical_performance_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "historical_performance_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "historical_performance_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      housekeeping_tasks: {
        Row: {
          assigned_to: string | null
          checked_at: string | null
          checked_by: string | null
          checklist: NonNullable<Json>
          comment: string | null
          created_at: string
          done_at: string | null
          id: string
          kind: string
          photo_paths: string[]
          priority: number
          room_id: string
          source_reservation_id: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["task_status"]
          task_date: string
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          checked_at?: string | null
          checked_by?: string | null
          checklist?: NonNullable<Json>
          comment?: string | null
          created_at?: string
          done_at?: string | null
          id?: string
          kind?: string
          photo_paths?: string[]
          priority?: number
          room_id: string
          source_reservation_id?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["task_status"]
          task_date?: string
        }
        Update: {
          assigned_to?: string | null
          checked_at?: string | null
          checked_by?: string | null
          checklist?: NonNullable<Json>
          comment?: string | null
          created_at?: string
          done_at?: string | null
          id?: string
          kind?: string
          photo_paths?: string[]
          priority?: number
          room_id?: string
          source_reservation_id?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["task_status"]
          task_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "housekeeping_tasks_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "housekeeping_tasks_checked_by_fkey"
            columns: ["checked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "housekeeping_tasks_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "housekeeping_tasks_source_reservation_id_fkey"
            columns: ["source_reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "housekeeping_tasks_source_reservation_id_fkey"
            columns: ["source_reservation_id"]
            isOneToOne: false
            referencedRelation: "v_reservation_balance"
            referencedColumns: ["reservation_id"]
          },
          {
            foreignKeyName: "housekeeping_tasks_source_reservation_id_fkey"
            columns: ["source_reservation_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["reservation_id"]
          },
        ]
      }
      interactions: {
        Row: {
          body: string | null
          contact_id: string | null
          created_by: string | null
          establishment_id: string
          guest_id: string | null
          id: string
          kind: string
          lead_id: string | null
          occurred_at: string
          subject: string | null
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          contact_id?: string | null
          created_by?: string | null
          establishment_id: string
          guest_id?: string | null
          id?: string
          kind: string
          lead_id?: string | null
          occurred_at?: string
          subject?: string | null
        }
        Update: {
          body?: string | null
          contact_id?: string | null
          created_by?: string | null
          establishment_id?: string
          guest_id?: string | null
          id?: string
          kind?: string
          lead_id?: string | null
          occurred_at?: string
          subject?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "interactions_contact_fk"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interactions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interactions_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interactions_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "interactions_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "interactions_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "interactions_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interactions_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["guest_id"]
          },
          {
            foreignKeyName: "interactions_lead_fk"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_items: {
        Row: {
          discount_pct: number
          id: string
          invoice_id: string
          label: string
          line_ht: number | null
          line_ttc: number | null
          nature: Database["public"]["Enums"]["revenue_nature"]
          quantity: number
          service_date: string | null
          sort_order: number
          source_invoice_id: string | null
          unit_price_ht: number
          vat_rate: number
        }
        ComputedFields: never
        Insert: {
          discount_pct?: number
          id?: string
          invoice_id: string
          label: string
          line_ht?: never
          line_ttc?: number | null
          nature: Database["public"]["Enums"]["revenue_nature"]
          quantity?: number
          service_date?: string | null
          sort_order?: number
          source_invoice_id?: string | null
          unit_price_ht: number
          vat_rate: number
        }
        Update: {
          discount_pct?: number
          id?: string
          invoice_id?: string
          label?: string
          line_ht?: never
          line_ttc?: number | null
          nature?: Database["public"]["Enums"]["revenue_nature"]
          quantity?: number
          service_date?: string | null
          sort_order?: number
          source_invoice_id?: string | null
          unit_price_ht?: number
          vat_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "invoice_items_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_items_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "v_invoice_balance"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "invoice_items_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "v_invoice_status"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "invoice_items_source_invoice_id_fkey"
            columns: ["source_invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_items_source_invoice_id_fkey"
            columns: ["source_invoice_id"]
            isOneToOne: false
            referencedRelation: "v_invoice_balance"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "invoice_items_source_invoice_id_fkey"
            columns: ["source_invoice_id"]
            isOneToOne: false
            referencedRelation: "v_invoice_status"
            referencedColumns: ["invoice_id"]
          },
        ]
      }
      invoice_sends: {
        Row: {
          channel: string
          id: string
          invoice_id: string
          note: string | null
          sent_at: string
          sent_by: string | null
          sent_to: string | null
        }
        ComputedFields: never
        Insert: {
          channel: string
          id?: string
          invoice_id: string
          note?: string | null
          sent_at?: string
          sent_by?: string | null
          sent_to?: string | null
        }
        Update: {
          channel?: string
          id?: string
          invoice_id?: string
          note?: string | null
          sent_at?: string
          sent_by?: string | null
          sent_to?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoice_sends_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_sends_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "v_invoice_balance"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "invoice_sends_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "v_invoice_status"
            referencedColumns: ["invoice_id"]
          },
        ]
      }
      invoices: {
        Row: {
          activity: Database["public"]["Enums"]["revenue_activity"]
          company_id: string | null
          contact_id: string | null
          created_at: string
          created_by: string | null
          credited_invoice_id: string | null
          customer_snapshot: Json | null
          due_date: string | null
          einvoice_platform: string | null
          einvoice_ref: string | null
          einvoice_status: string | null
          establishment_id: string
          event_id: string | null
          folio_id: string | null
          guest_id: string | null
          id: string
          issue_date: string | null
          issued_by: string | null
          kind: Database["public"]["Enums"]["invoice_kind"]
          notes: string | null
          number: string | null
          payment_terms: string | null
          pdf_path: string | null
          pdf_sha256: string | null
          quote_id: string | null
          reservation_id: string | null
          seller_snapshot: Json | null
          sent_at: string | null
          status: Database["public"]["Enums"]["invoice_status"]
          total_ht: number
          total_ttc: number
          total_vat: number
          updated_at: string
          vat_breakdown: Json | null
        }
        ComputedFields: never
        Insert: {
          activity: Database["public"]["Enums"]["revenue_activity"]
          company_id?: string | null
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          credited_invoice_id?: string | null
          customer_snapshot?: Json | null
          due_date?: string | null
          einvoice_platform?: string | null
          einvoice_ref?: string | null
          einvoice_status?: string | null
          establishment_id: string
          event_id?: string | null
          folio_id?: string | null
          guest_id?: string | null
          id?: string
          issue_date?: string | null
          issued_by?: string | null
          kind?: Database["public"]["Enums"]["invoice_kind"]
          notes?: string | null
          number?: string | null
          payment_terms?: string | null
          pdf_path?: string | null
          pdf_sha256?: string | null
          quote_id?: string | null
          reservation_id?: string | null
          seller_snapshot?: Json | null
          sent_at?: string | null
          status?: Database["public"]["Enums"]["invoice_status"]
          total_ht?: number
          total_ttc?: number
          total_vat?: number
          updated_at?: string
          vat_breakdown?: Json | null
        }
        Update: {
          activity?: Database["public"]["Enums"]["revenue_activity"]
          company_id?: string | null
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          credited_invoice_id?: string | null
          customer_snapshot?: Json | null
          due_date?: string | null
          einvoice_platform?: string | null
          einvoice_ref?: string | null
          einvoice_status?: string | null
          establishment_id?: string
          event_id?: string | null
          folio_id?: string | null
          guest_id?: string | null
          id?: string
          issue_date?: string | null
          issued_by?: string | null
          kind?: Database["public"]["Enums"]["invoice_kind"]
          notes?: string | null
          number?: string | null
          payment_terms?: string | null
          pdf_path?: string | null
          pdf_sha256?: string | null
          quote_id?: string | null
          reservation_id?: string | null
          seller_snapshot?: Json | null
          sent_at?: string | null
          status?: Database["public"]["Enums"]["invoice_status"]
          total_ht?: number
          total_ttc?: number
          total_vat?: number
          updated_at?: string
          vat_breakdown?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "invoices_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_credited_invoice_id_fkey"
            columns: ["credited_invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_credited_invoice_id_fkey"
            columns: ["credited_invoice_id"]
            isOneToOne: false
            referencedRelation: "v_invoice_balance"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "invoices_credited_invoice_id_fkey"
            columns: ["credited_invoice_id"]
            isOneToOne: false
            referencedRelation: "v_invoice_status"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "invoices_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "v_event_balance"
            referencedColumns: ["event_id"]
          },
          {
            foreignKeyName: "invoices_folio_id_fkey"
            columns: ["folio_id"]
            isOneToOne: false
            referencedRelation: "reservation_folios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["guest_id"]
          },
          {
            foreignKeyName: "invoices_issued_by_fkey"
            columns: ["issued_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "v_reservation_balance"
            referencedColumns: ["reservation_id"]
          },
          {
            foreignKeyName: "invoices_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["reservation_id"]
          },
        ]
      }
      lead_submissions: {
        Row: {
          created_at: string
          id: number
          ip_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: never
          ip_hash: string
        }
        Update: {
          created_at?: string
          id?: never
          ip_hash?: string
        }
        Relationships: []
      }
      leads: {
        Row: {
          budget_estimate: number | null
          company_id: string | null
          contact_id: string
          created_at: string
          desired_date: string | null
          desired_date_alt: string | null
          establishment_id: string
          event_type_id: string | null
          guests_count: number | null
          id: string
          lost_reason: string | null
          needs: string | null
          next_action: string | null
          next_action_at: string | null
          owner_id: string | null
          stage: Database["public"]["Enums"]["pipeline_stage"]
          stage_changed_at: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          budget_estimate?: number | null
          company_id?: string | null
          contact_id: string
          created_at?: string
          desired_date?: string | null
          desired_date_alt?: string | null
          establishment_id: string
          event_type_id?: string | null
          guests_count?: number | null
          id?: string
          lost_reason?: string | null
          needs?: string | null
          next_action?: string | null
          next_action_at?: string | null
          owner_id?: string | null
          stage?: Database["public"]["Enums"]["pipeline_stage"]
          stage_changed_at?: string
          title: string
          updated_at?: string
        }
        Update: {
          budget_estimate?: number | null
          company_id?: string | null
          contact_id?: string
          created_at?: string
          desired_date?: string | null
          desired_date_alt?: string | null
          establishment_id?: string
          event_type_id?: string | null
          guests_count?: number | null
          id?: string
          lost_reason?: string | null
          needs?: string | null
          next_action?: string | null
          next_action_at?: string | null
          owner_id?: string | null
          stage?: Database["public"]["Enums"]["pipeline_stage"]
          stage_changed_at?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "leads_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "leads_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "leads_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "leads_event_type_id_fkey"
            columns: ["event_type_id"]
            isOneToOne: false
            referencedRelation: "event_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      local_events: {
        Row: {
          category: string
          created_by: string | null
          end_date: string
          establishment_id: string
          estimated_demand: string | null
          event_id: string | null
          id: string
          impact: Database["public"]["Enums"]["impact_level"]
          name: string
          notes: string | null
          source: string
          source_url: string | null
          start_date: string
        }
        ComputedFields: never
        Insert: {
          category: string
          created_by?: string | null
          end_date: string
          establishment_id: string
          estimated_demand?: string | null
          event_id?: string | null
          id?: string
          impact?: Database["public"]["Enums"]["impact_level"]
          name: string
          notes?: string | null
          source?: string
          source_url?: string | null
          start_date: string
        }
        Update: {
          category?: string
          created_by?: string | null
          end_date?: string
          establishment_id?: string
          estimated_demand?: string | null
          event_id?: string | null
          id?: string
          impact?: Database["public"]["Enums"]["impact_level"]
          name?: string
          notes?: string | null
          source?: string
          source_url?: string | null
          start_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "local_events_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "local_events_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "local_events_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "local_events_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "local_events_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "local_events_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "local_events_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "v_event_balance"
            referencedColumns: ["event_id"]
          },
        ]
      }
      maintenance_tickets: {
        Row: {
          assigned_to: string | null
          block_from: string | null
          block_to: string | null
          blocks_room: boolean
          closed_at: string | null
          comments: NonNullable<Json>
          cost_ht: number | null
          created_at: string
          created_by: string | null
          description: string | null
          equipment_id: string | null
          establishment_id: string
          id: string
          intervention_date: string | null
          photo_paths: string[]
          priority: string
          room_id: string | null
          status: Database["public"]["Enums"]["ticket_status"]
          supplier_id: string | null
          title: string
          updated_at: string
          zone: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          block_from?: string | null
          block_to?: string | null
          blocks_room?: boolean
          closed_at?: string | null
          comments?: NonNullable<Json>
          cost_ht?: number | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          equipment_id?: string | null
          establishment_id: string
          id?: string
          intervention_date?: string | null
          photo_paths?: string[]
          priority?: string
          room_id?: string | null
          status?: Database["public"]["Enums"]["ticket_status"]
          supplier_id?: string | null
          title: string
          updated_at?: string
          zone?: string | null
        }
        Update: {
          assigned_to?: string | null
          block_from?: string | null
          block_to?: string | null
          blocks_room?: boolean
          closed_at?: string | null
          comments?: NonNullable<Json>
          cost_ht?: number | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          equipment_id?: string | null
          establishment_id?: string
          id?: string
          intervention_date?: string | null
          photo_paths?: string[]
          priority?: string
          room_id?: string | null
          status?: Database["public"]["Enums"]["ticket_status"]
          supplier_id?: string | null
          title?: string
          updated_at?: string
          zone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "maintenance_tickets_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "maintenance_tickets_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "maintenance_tickets_equipment_id_fkey"
            columns: ["equipment_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "maintenance_tickets_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "maintenance_tickets_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "maintenance_tickets_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "maintenance_tickets_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "maintenance_tickets_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_supplier_fk"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          dedupe_key: string | null
          establishment_id: string
          id: string
          kind: string
          link_id: string | null
          link_table: string | null
          read_at: string | null
          recipient_id: string | null
          recipient_role: Database["public"]["Enums"]["app_role"] | null
          severity: string
          title: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          dedupe_key?: string | null
          establishment_id: string
          id?: string
          kind: string
          link_id?: string | null
          link_table?: string | null
          read_at?: string | null
          recipient_id?: string | null
          recipient_role?: Database["public"]["Enums"]["app_role"] | null
          severity?: string
          title: string
        }
        Update: {
          body?: string | null
          created_at?: string
          dedupe_key?: string | null
          establishment_id?: string
          id?: string
          kind?: string
          link_id?: string | null
          link_table?: string | null
          read_at?: string | null
          recipient_id?: string | null
          recipient_role?: Database["public"]["Enums"]["app_role"] | null
          severity?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "notifications_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "notifications_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "notifications_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      otb_snapshots: {
        Row: {
          establishment_id: string
          revenue_ttc: number
          room_type_id: string
          rooms_sold: number
          snapshot_date: string
          stay_date: string
        }
        ComputedFields: never
        Insert: {
          establishment_id: string
          revenue_ttc: number
          room_type_id: string
          rooms_sold: number
          snapshot_date: string
          stay_date: string
        }
        Update: {
          establishment_id?: string
          revenue_ttc?: number
          room_type_id?: string
          rooms_sold?: number
          snapshot_date?: string
          stay_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "otb_snapshots_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "otb_snapshots_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "otb_snapshots_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "otb_snapshots_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "otb_snapshots_room_type_id_fkey"
            columns: ["room_type_id"]
            isOneToOne: false
            referencedRelation: "room_types"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_methods: {
        Row: {
          active: boolean
          code: string
          establishment_id: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          establishment_id: string
          id?: string
          name: string
        }
        Update: {
          active?: boolean
          code?: string
          establishment_id?: string
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_methods_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_methods_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "payment_methods_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "payment_methods_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      payment_schedules: {
        Row: {
          amount_ttc: number
          due_date: string
          establishment_id: string
          event_id: string | null
          id: string
          invoice_id: string | null
          label: string
          quote_id: string | null
          reminder_sent_at: string | null
          reservation_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_ttc: number
          due_date: string
          establishment_id: string
          event_id?: string | null
          id?: string
          invoice_id?: string | null
          label: string
          quote_id?: string | null
          reminder_sent_at?: string | null
          reservation_id?: string | null
        }
        Update: {
          amount_ttc?: number
          due_date?: string
          establishment_id?: string
          event_id?: string | null
          id?: string
          invoice_id?: string | null
          label?: string
          quote_id?: string | null
          reminder_sent_at?: string | null
          reservation_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_schedules_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_schedules_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "payment_schedules_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "payment_schedules_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "payment_schedules_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_schedules_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "v_event_balance"
            referencedColumns: ["event_id"]
          },
          {
            foreignKeyName: "payment_schedules_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_schedules_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_schedules_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "v_reservation_balance"
            referencedColumns: ["reservation_id"]
          },
          {
            foreignKeyName: "payment_schedules_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["reservation_id"]
          },
          {
            foreignKeyName: "ps_invoice_fk"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ps_invoice_fk"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "v_invoice_balance"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "ps_invoice_fk"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "v_invoice_status"
            referencedColumns: ["invoice_id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          establishment_id: string
          event_id: string | null
          folio_id: string | null
          id: string
          invoice_id: string | null
          method_id: string
          notes: string | null
          payer_name: string | null
          psp_provider: string | null
          psp_reference: string | null
          received_on: string
          reconciled: boolean
          reconciled_at: string | null
          reference: string | null
          reservation_id: string | null
          schedule_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          establishment_id: string
          event_id?: string | null
          folio_id?: string | null
          id?: string
          invoice_id?: string | null
          method_id: string
          notes?: string | null
          payer_name?: string | null
          psp_provider?: string | null
          psp_reference?: string | null
          received_on?: string
          reconciled?: boolean
          reconciled_at?: string | null
          reference?: string | null
          reservation_id?: string | null
          schedule_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          establishment_id?: string
          event_id?: string | null
          folio_id?: string | null
          id?: string
          invoice_id?: string | null
          method_id?: string
          notes?: string | null
          payer_name?: string | null
          psp_provider?: string | null
          psp_reference?: string | null
          received_on?: string
          reconciled?: boolean
          reconciled_at?: string | null
          reference?: string | null
          reservation_id?: string | null
          schedule_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "payments_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "payments_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "payments_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "v_event_balance"
            referencedColumns: ["event_id"]
          },
          {
            foreignKeyName: "payments_folio_id_fkey"
            columns: ["folio_id"]
            isOneToOne: false
            referencedRelation: "reservation_folios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "v_invoice_balance"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "payments_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "v_invoice_status"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "payments_method_id_fkey"
            columns: ["method_id"]
            isOneToOne: false
            referencedRelation: "payment_methods"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "v_reservation_balance"
            referencedColumns: ["reservation_id"]
          },
          {
            foreignKeyName: "payments_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["reservation_id"]
          },
          {
            foreignKeyName: "payments_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "payment_schedules"
            referencedColumns: ["id"]
          },
        ]
      }
      permissions: {
        Row: {
          code: string
          label: string
          module: string
        }
        ComputedFields: never
        Insert: {
          code: string
          label: string
          module: string
        }
        Update: {
          code?: string
          label?: string
          module?: string
        }
        Relationships: []
      }
      price_lists: {
        Row: {
          code: string
          establishment_id: string
          id: string
          name: string
          priority: number
        }
        ComputedFields: never
        Insert: {
          code: string
          establishment_id: string
          id?: string
          name: string
          priority?: number
        }
        Update: {
          code?: string
          establishment_id?: string
          id?: string
          name?: string
          priority?: number
        }
        Relationships: [
          {
            foreignKeyName: "price_lists_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_lists_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "price_lists_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "price_lists_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      pricing_recommendations: {
        Row: {
          capacity: number | null
          computed_at: string
          confidence: number
          current_price_ttc: number
          decided_at: string | null
          decided_by: string | null
          decision_comment: string | null
          delta_eur: number | null
          demand_level: string
          est_revenue_impact_ttc: number | null
          establishment_id: string
          factors: NonNullable<Json>
          id: string
          justification: string
          lead_days: number | null
          occupancy: number | null
          pickup_7d: number | null
          rate_plan_id: string
          recommended_price_ttc: number
          room_type_id: string
          rooms_sold: number | null
          status: Database["public"]["Enums"]["reco_status"]
          stay_date: string
        }
        ComputedFields: never
        Insert: {
          capacity?: number | null
          computed_at?: string
          confidence: number
          current_price_ttc: number
          decided_at?: string | null
          decided_by?: string | null
          decision_comment?: string | null
          delta_eur?: never
          demand_level: string
          est_revenue_impact_ttc?: number | null
          establishment_id: string
          factors: NonNullable<Json>
          id?: string
          justification: string
          lead_days?: number | null
          occupancy?: number | null
          pickup_7d?: number | null
          rate_plan_id: string
          recommended_price_ttc: number
          room_type_id: string
          rooms_sold?: number | null
          status?: Database["public"]["Enums"]["reco_status"]
          stay_date: string
        }
        Update: {
          capacity?: number | null
          computed_at?: string
          confidence?: number
          current_price_ttc?: number
          decided_at?: string | null
          decided_by?: string | null
          decision_comment?: string | null
          delta_eur?: never
          demand_level?: string
          est_revenue_impact_ttc?: number | null
          establishment_id?: string
          factors?: NonNullable<Json>
          id?: string
          justification?: string
          lead_days?: number | null
          occupancy?: number | null
          pickup_7d?: number | null
          rate_plan_id?: string
          recommended_price_ttc?: number
          room_type_id?: string
          rooms_sold?: number | null
          status?: Database["public"]["Enums"]["reco_status"]
          stay_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "pricing_recommendations_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pricing_recommendations_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pricing_recommendations_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "pricing_recommendations_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "pricing_recommendations_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "pricing_recommendations_rate_plan_id_fkey"
            columns: ["rate_plan_id"]
            isOneToOne: false
            referencedRelation: "rate_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pricing_recommendations_room_type_id_fkey"
            columns: ["room_type_id"]
            isOneToOne: false
            referencedRelation: "room_types"
            referencedColumns: ["id"]
          },
        ]
      }
      pricing_rules: {
        Row: {
          active: boolean
          base_price_ttc: number
          establishment_id: string
          event_uplift_pct: NonNullable<Json>
          high_occ_threshold: number
          high_occ_uplift_pct: number
          id: string
          low_demand_discount_pct: number
          low_demand_lead_days: number
          low_demand_occ: number
          max_price_ttc: number
          min_change_eur: number
          min_price_ttc: number
          pickup_trigger_rooms: number
          pickup_uplift_pct: number
          reference_rate_plan_id: string
          room_type_id: string
          rounding_step: number
          very_high_occ_threshold: number
          very_high_occ_uplift_pct: number
          weekend_days: number[]
          weekend_uplift_pct: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          base_price_ttc: number
          establishment_id: string
          event_uplift_pct?: NonNullable<Json>
          high_occ_threshold?: number
          high_occ_uplift_pct?: number
          id?: string
          low_demand_discount_pct?: number
          low_demand_lead_days?: number
          low_demand_occ?: number
          max_price_ttc: number
          min_change_eur?: number
          min_price_ttc: number
          pickup_trigger_rooms?: number
          pickup_uplift_pct?: number
          reference_rate_plan_id: string
          room_type_id: string
          rounding_step?: number
          very_high_occ_threshold?: number
          very_high_occ_uplift_pct?: number
          weekend_days?: number[]
          weekend_uplift_pct?: number
        }
        Update: {
          active?: boolean
          base_price_ttc?: number
          establishment_id?: string
          event_uplift_pct?: NonNullable<Json>
          high_occ_threshold?: number
          high_occ_uplift_pct?: number
          id?: string
          low_demand_discount_pct?: number
          low_demand_lead_days?: number
          low_demand_occ?: number
          max_price_ttc?: number
          min_change_eur?: number
          min_price_ttc?: number
          pickup_trigger_rooms?: number
          pickup_uplift_pct?: number
          reference_rate_plan_id?: string
          room_type_id?: string
          rounding_step?: number
          very_high_occ_threshold?: number
          very_high_occ_uplift_pct?: number
          weekend_days?: number[]
          weekend_uplift_pct?: number
        }
        Relationships: [
          {
            foreignKeyName: "pricing_rules_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pricing_rules_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "pricing_rules_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "pricing_rules_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "pricing_rules_reference_rate_plan_id_fkey"
            columns: ["reference_rate_plan_id"]
            isOneToOne: false
            referencedRelation: "rate_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pricing_rules_room_type_id_fkey"
            columns: ["room_type_id"]
            isOneToOne: false
            referencedRelation: "room_types"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          active: boolean
          created_at: string
          default_establishment_id: string | null
          email: string | null
          full_name: string
          id: string
          phone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          default_establishment_id?: string | null
          email?: string | null
          full_name?: string
          id: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          default_establishment_id?: string | null
          email?: string | null
          full_name?: string
          id?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_default_establishment_id_fkey"
            columns: ["default_establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_default_establishment_id_fkey"
            columns: ["default_establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "profiles_default_establishment_id_fkey"
            columns: ["default_establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "profiles_default_establishment_id_fkey"
            columns: ["default_establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      quote_acceptances: {
        Row: {
          accepted_at: string
          ip: string | null
          pdf_sha256: string | null
          quote_id: string
          signer_name: string
          signer_role: string | null
          total_ttc: number
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string
          ip?: string | null
          pdf_sha256?: string | null
          quote_id: string
          signer_name: string
          signer_role?: string | null
          total_ttc: number
          user_agent?: string | null
        }
        Update: {
          accepted_at?: string
          ip?: string | null
          pdf_sha256?: string | null
          quote_id?: string
          signer_name?: string
          signer_role?: string | null
          total_ttc?: number
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quote_acceptances_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: true
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_items: {
        Row: {
          description: string | null
          discount_pct: number
          id: string
          item_id: string | null
          label: string
          line_ht: number | null
          nature: Database["public"]["Enums"]["revenue_nature"]
          quantity: number
          quote_id: string
          section: string | null
          service_date: string | null
          sort_order: number
          unit: string | null
          unit_price_ht: number
          vat_rate: number
        }
        ComputedFields: never
        Insert: {
          description?: string | null
          discount_pct?: number
          id?: string
          item_id?: string | null
          label: string
          line_ht?: never
          nature: Database["public"]["Enums"]["revenue_nature"]
          quantity?: number
          quote_id: string
          section?: string | null
          service_date?: string | null
          sort_order?: number
          unit?: string | null
          unit_price_ht: number
          vat_rate: number
        }
        Update: {
          description?: string | null
          discount_pct?: number
          id?: string
          item_id?: string | null
          label?: string
          line_ht?: never
          nature?: Database["public"]["Enums"]["revenue_nature"]
          quantity?: number
          quote_id?: string
          section?: string | null
          service_date?: string | null
          sort_order?: number
          unit?: string | null
          unit_price_ht?: number
          vat_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "quote_items_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_items_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_links: {
        Row: {
          created_at: string
          created_by: string | null
          quote_id: string
          revoked_at: string | null
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          quote_id: string
          revoked_at?: string | null
          token_hash: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          quote_id?: string
          revoked_at?: string | null
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "quote_links_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_template_items: {
        Row: {
          description: string | null
          id: string
          label: string
          nature: Database["public"]["Enums"]["revenue_nature"]
          per_person: boolean
          quantity: number
          section: string | null
          sort_order: number
          template_id: string
          unit: string | null
          unit_price_ht: number
          vat_rate: number
        }
        ComputedFields: never
        Insert: {
          description?: string | null
          id?: string
          label: string
          nature?: Database["public"]["Enums"]["revenue_nature"]
          per_person?: boolean
          quantity?: number
          section?: string | null
          sort_order?: number
          template_id: string
          unit?: string | null
          unit_price_ht: number
          vat_rate: number
        }
        Update: {
          description?: string | null
          id?: string
          label?: string
          nature?: Database["public"]["Enums"]["revenue_nature"]
          per_person?: boolean
          quantity?: number
          section?: string | null
          sort_order?: number
          template_id?: string
          unit?: string | null
          unit_price_ht?: number
          vat_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "quote_template_items_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "quote_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_templates: {
        Row: {
          active: boolean
          activity: Database["public"]["Enums"]["revenue_activity"]
          cancellation_terms: string | null
          commercial_terms: string | null
          deposit_pct: number
          establishment_id: string
          id: string
          intro_text: string | null
          name: string
          payment_terms: string | null
          photo_paths: string[]
          sort_order: number
          updated_at: string
          validity_days: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          activity: Database["public"]["Enums"]["revenue_activity"]
          cancellation_terms?: string | null
          commercial_terms?: string | null
          deposit_pct?: number
          establishment_id: string
          id?: string
          intro_text?: string | null
          name: string
          payment_terms?: string | null
          photo_paths?: string[]
          sort_order?: number
          updated_at?: string
          validity_days?: number
        }
        Update: {
          active?: boolean
          activity?: Database["public"]["Enums"]["revenue_activity"]
          cancellation_terms?: string | null
          commercial_terms?: string | null
          deposit_pct?: number
          establishment_id?: string
          id?: string
          intro_text?: string | null
          name?: string
          payment_terms?: string | null
          photo_paths?: string[]
          sort_order?: number
          updated_at?: string
          validity_days?: number
        }
        Relationships: [
          {
            foreignKeyName: "quote_templates_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_templates_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "quote_templates_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "quote_templates_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      quotes: {
        Row: {
          accepted_at: string | null
          activity: Database["public"]["Enums"]["revenue_activity"]
          cancellation_terms: string | null
          commercial_terms: string | null
          company_id: string | null
          contact_id: string | null
          created_at: string
          created_by: string | null
          customer_snapshot: Json | null
          deposit_pct: number
          establishment_id: string
          event_id: string | null
          global_discount_pct: number
          guest_id: string | null
          id: string
          intro_text: string | null
          lead_id: string | null
          number: string | null
          origin: string
          parent_quote_id: string | null
          payment_terms: string | null
          pdf_path: string | null
          photo_paths: string[]
          price_list_code: string
          sent_at: string | null
          signature_provider: string | null
          signature_ref: string | null
          status: Database["public"]["Enums"]["quote_status"]
          title: string | null
          total_ht: number
          total_ttc: number
          total_vat: number
          updated_at: string
          valid_until: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          activity: Database["public"]["Enums"]["revenue_activity"]
          cancellation_terms?: string | null
          commercial_terms?: string | null
          company_id?: string | null
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_snapshot?: Json | null
          deposit_pct?: number
          establishment_id: string
          event_id?: string | null
          global_discount_pct?: number
          guest_id?: string | null
          id?: string
          intro_text?: string | null
          lead_id?: string | null
          number?: string | null
          origin?: string
          parent_quote_id?: string | null
          payment_terms?: string | null
          pdf_path?: string | null
          photo_paths?: string[]
          price_list_code?: string
          sent_at?: string | null
          signature_provider?: string | null
          signature_ref?: string | null
          status?: Database["public"]["Enums"]["quote_status"]
          title?: string | null
          total_ht?: number
          total_ttc?: number
          total_vat?: number
          updated_at?: string
          valid_until?: string | null
          version?: number
        }
        Update: {
          accepted_at?: string | null
          activity?: Database["public"]["Enums"]["revenue_activity"]
          cancellation_terms?: string | null
          commercial_terms?: string | null
          company_id?: string | null
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_snapshot?: Json | null
          deposit_pct?: number
          establishment_id?: string
          event_id?: string | null
          global_discount_pct?: number
          guest_id?: string | null
          id?: string
          intro_text?: string | null
          lead_id?: string | null
          number?: string | null
          origin?: string
          parent_quote_id?: string | null
          payment_terms?: string | null
          pdf_path?: string | null
          photo_paths?: string[]
          price_list_code?: string
          sent_at?: string | null
          signature_provider?: string | null
          signature_ref?: string | null
          status?: Database["public"]["Enums"]["quote_status"]
          title?: string | null
          total_ht?: number
          total_ttc?: number
          total_vat?: number
          updated_at?: string
          valid_until?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "quotes_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "quotes_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "quotes_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "quotes_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "v_event_balance"
            referencedColumns: ["event_id"]
          },
          {
            foreignKeyName: "quotes_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["guest_id"]
          },
          {
            foreignKeyName: "quotes_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_parent_quote_id_fkey"
            columns: ["parent_quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_plans: {
        Row: {
          active: boolean
          cancellation_days: number | null
          cancellation_policy: string | null
          channel_ids: string[]
          code: string
          deposit_pct: number
          derived_from: string | null
          derived_pct: number | null
          establishment_id: string
          id: string
          includes_breakfast: boolean
          kind: Database["public"]["Enums"]["rate_kind"]
          name: string
          vat_rate: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          cancellation_days?: number | null
          cancellation_policy?: string | null
          channel_ids?: string[]
          code: string
          deposit_pct?: number
          derived_from?: string | null
          derived_pct?: number | null
          establishment_id: string
          id?: string
          includes_breakfast?: boolean
          kind: Database["public"]["Enums"]["rate_kind"]
          name: string
          vat_rate?: number
        }
        Update: {
          active?: boolean
          cancellation_days?: number | null
          cancellation_policy?: string | null
          channel_ids?: string[]
          code?: string
          deposit_pct?: number
          derived_from?: string | null
          derived_pct?: number | null
          establishment_id?: string
          id?: string
          includes_breakfast?: boolean
          kind?: Database["public"]["Enums"]["rate_kind"]
          name?: string
          vat_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "rate_plans_derived_from_fkey"
            columns: ["derived_from"]
            isOneToOne: false
            referencedRelation: "rate_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rate_plans_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rate_plans_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "rate_plans_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "rate_plans_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      reservation_channels: {
        Row: {
          active: boolean
          code: string
          commission_pct: number
          establishment_id: string
          fixed_fee: number
          id: string
          is_ota: boolean
          name: string
          rate_plan_id: string | null
          units_for_sale: number | null
          whole_property: boolean
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          commission_pct?: number
          establishment_id: string
          fixed_fee?: number
          id?: string
          is_ota?: boolean
          name: string
          rate_plan_id?: string | null
          units_for_sale?: number | null
          whole_property?: boolean
        }
        Update: {
          active?: boolean
          code?: string
          commission_pct?: number
          establishment_id?: string
          fixed_fee?: number
          id?: string
          is_ota?: boolean
          name?: string
          rate_plan_id?: string | null
          units_for_sale?: number | null
          whole_property?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "reservation_channels_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_channels_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "reservation_channels_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "reservation_channels_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "reservation_channels_rate_plan_id_fkey"
            columns: ["rate_plan_id"]
            isOneToOne: false
            referencedRelation: "rate_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      reservation_charges: {
        Row: {
          charge_date: string
          created_at: string
          created_by: string | null
          folio_id: string | null
          id: string
          invoiced_in: string | null
          item_id: string | null
          label: string
          nature: Database["public"]["Enums"]["revenue_nature"]
          quantity: number
          reservation_id: string
          transferred_from: string | null
          unit_price_ttc: number
          vat_rate: number
        }
        ComputedFields: never
        Insert: {
          charge_date?: string
          created_at?: string
          created_by?: string | null
          folio_id?: string | null
          id?: string
          invoiced_in?: string | null
          item_id?: string | null
          label: string
          nature: Database["public"]["Enums"]["revenue_nature"]
          quantity?: number
          reservation_id: string
          transferred_from?: string | null
          unit_price_ttc: number
          vat_rate: number
        }
        Update: {
          charge_date?: string
          created_at?: string
          created_by?: string | null
          folio_id?: string | null
          id?: string
          invoiced_in?: string | null
          item_id?: string | null
          label?: string
          nature?: Database["public"]["Enums"]["revenue_nature"]
          quantity?: number
          reservation_id?: string
          transferred_from?: string | null
          unit_price_ttc?: number
          vat_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "rc_invoice_fk"
            columns: ["invoiced_in"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rc_invoice_fk"
            columns: ["invoiced_in"]
            isOneToOne: false
            referencedRelation: "v_invoice_balance"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "rc_invoice_fk"
            columns: ["invoiced_in"]
            isOneToOne: false
            referencedRelation: "v_invoice_status"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "reservation_charges_folio_id_fkey"
            columns: ["folio_id"]
            isOneToOne: false
            referencedRelation: "reservation_folios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_charges_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_charges_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_charges_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "v_reservation_balance"
            referencedColumns: ["reservation_id"]
          },
          {
            foreignKeyName: "reservation_charges_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["reservation_id"]
          },
          {
            foreignKeyName: "reservation_charges_transferred_from_fkey"
            columns: ["transferred_from"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_charges_transferred_from_fkey"
            columns: ["transferred_from"]
            isOneToOne: false
            referencedRelation: "v_reservation_balance"
            referencedColumns: ["reservation_id"]
          },
          {
            foreignKeyName: "reservation_charges_transferred_from_fkey"
            columns: ["transferred_from"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["reservation_id"]
          },
        ]
      }
      reservation_folios: {
        Row: {
          company_id: string | null
          created_at: string
          guest_id: string | null
          id: string
          name: string
          position: number
          reservation_id: string
        }
        ComputedFields: never
        Insert: {
          company_id?: string | null
          created_at?: string
          guest_id?: string | null
          id?: string
          name: string
          position: number
          reservation_id: string
        }
        Update: {
          company_id?: string | null
          created_at?: string
          guest_id?: string | null
          id?: string
          name?: string
          position?: number
          reservation_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reservation_folios_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_folios_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_folios_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["guest_id"]
          },
          {
            foreignKeyName: "reservation_folios_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_folios_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "v_reservation_balance"
            referencedColumns: ["reservation_id"]
          },
          {
            foreignKeyName: "reservation_folios_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["reservation_id"]
          },
        ]
      }
      reservation_room_nights: {
        Row: {
          folio_id: string | null
          invoiced_in: string | null
          rate_ht: number | null
          rate_ttc: number
          reservation_room_id: string
          stay_date: string
          vat_rate: number
        }
        ComputedFields: never
        Insert: {
          folio_id?: string | null
          invoiced_in?: string | null
          rate_ht?: never
          rate_ttc: number
          reservation_room_id: string
          stay_date: string
          vat_rate: number
        }
        Update: {
          folio_id?: string | null
          invoiced_in?: string | null
          rate_ht?: never
          rate_ttc?: number
          reservation_room_id?: string
          stay_date?: string
          vat_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "reservation_room_nights_folio_id_fkey"
            columns: ["folio_id"]
            isOneToOne: false
            referencedRelation: "reservation_folios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_room_nights_invoiced_in_fkey"
            columns: ["invoiced_in"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_room_nights_invoiced_in_fkey"
            columns: ["invoiced_in"]
            isOneToOne: false
            referencedRelation: "v_invoice_balance"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "reservation_room_nights_invoiced_in_fkey"
            columns: ["invoiced_in"]
            isOneToOne: false
            referencedRelation: "v_invoice_status"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "reservation_room_nights_reservation_room_id_fkey"
            columns: ["reservation_room_id"]
            isOneToOne: false
            referencedRelation: "reservation_rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_room_nights_reservation_room_id_fkey"
            columns: ["reservation_room_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["reservation_room_id"]
          },
        ]
      }
      reservation_rooms: {
        Row: {
          adults: number
          arrival_date: string
          children: number
          created_at: string
          departure_date: string
          id: string
          move_reason: string | null
          moved_at: string | null
          nightly_rate_ttc: number
          occupant_name: string | null
          reservation_id: string
          room_id: string | null
          room_type_id: string
          vat_rate: number
        }
        ComputedFields: never
        Insert: {
          adults?: number
          arrival_date: string
          children?: number
          created_at?: string
          departure_date: string
          id?: string
          move_reason?: string | null
          moved_at?: string | null
          nightly_rate_ttc?: number
          occupant_name?: string | null
          reservation_id: string
          room_id?: string | null
          room_type_id: string
          vat_rate?: number
        }
        Update: {
          adults?: number
          arrival_date?: string
          children?: number
          created_at?: string
          departure_date?: string
          id?: string
          move_reason?: string | null
          moved_at?: string | null
          nightly_rate_ttc?: number
          occupant_name?: string | null
          reservation_id?: string
          room_id?: string | null
          room_type_id?: string
          vat_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "reservation_rooms_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_rooms_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "v_reservation_balance"
            referencedColumns: ["reservation_id"]
          },
          {
            foreignKeyName: "reservation_rooms_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["reservation_id"]
          },
          {
            foreignKeyName: "reservation_rooms_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_rooms_room_type_id_fkey"
            columns: ["room_type_id"]
            isOneToOne: false
            referencedRelation: "room_types"
            referencedColumns: ["id"]
          },
        ]
      }
      reservations: {
        Row: {
          adults: number
          arrival_date: string
          booking_conditions: string | null
          cancel_reason: string | null
          cancellation_policy: string | null
          cancelled_at: string | null
          channel_id: string
          checked_in_at: string | null
          checked_out_at: string | null
          children: number
          created_at: string
          created_by: string | null
          departure_date: string
          deposit_required: number
          duplicated_from: string | null
          establishment_id: string
          eta: string | null
          etd: string | null
          external_ref: string | null
          group_id: string | null
          guest_id: string
          id: string
          nights: number | null
          number: string
          option_expires_at: string | null
          rate_plan_id: string | null
          special_requests: string | null
          status: Database["public"]["Enums"]["reservation_status"]
          stay_purpose: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          adults?: number
          arrival_date: string
          booking_conditions?: string | null
          cancel_reason?: string | null
          cancellation_policy?: string | null
          cancelled_at?: string | null
          channel_id: string
          checked_in_at?: string | null
          checked_out_at?: string | null
          children?: number
          created_at?: string
          created_by?: string | null
          departure_date: string
          deposit_required?: number
          duplicated_from?: string | null
          establishment_id: string
          eta?: string | null
          etd?: string | null
          external_ref?: string | null
          group_id?: string | null
          guest_id: string
          id?: string
          nights?: never
          number: string
          option_expires_at?: string | null
          rate_plan_id?: string | null
          special_requests?: string | null
          status?: Database["public"]["Enums"]["reservation_status"]
          stay_purpose?: string | null
          updated_at?: string
        }
        Update: {
          adults?: number
          arrival_date?: string
          booking_conditions?: string | null
          cancel_reason?: string | null
          cancellation_policy?: string | null
          cancelled_at?: string | null
          channel_id?: string
          checked_in_at?: string | null
          checked_out_at?: string | null
          children?: number
          created_at?: string
          created_by?: string | null
          departure_date?: string
          deposit_required?: number
          duplicated_from?: string | null
          establishment_id?: string
          eta?: string | null
          etd?: string | null
          external_ref?: string | null
          group_id?: string | null
          guest_id?: string
          id?: string
          nights?: never
          number?: string
          option_expires_at?: string | null
          rate_plan_id?: string | null
          special_requests?: string | null
          status?: Database["public"]["Enums"]["reservation_status"]
          stay_purpose?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reservations_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "reservation_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_duplicated_from_fkey"
            columns: ["duplicated_from"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_duplicated_from_fkey"
            columns: ["duplicated_from"]
            isOneToOne: false
            referencedRelation: "v_reservation_balance"
            referencedColumns: ["reservation_id"]
          },
          {
            foreignKeyName: "reservations_duplicated_from_fkey"
            columns: ["duplicated_from"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["reservation_id"]
          },
          {
            foreignKeyName: "reservations_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "reservations_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "reservations_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "reservations_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["guest_id"]
          },
          {
            foreignKeyName: "reservations_rate_plan_id_fkey"
            columns: ["rate_plan_id"]
            isOneToOne: false
            referencedRelation: "rate_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      revenue_benchmark_daily: {
        Row: {
          establishment_id: string
          gap_pct: number | null
          max_ttc: number | null
          median_ttc: number | null
          min_ttc: number | null
          my_price_ttc: number | null
          n: number
          occupancy: number | null
          snapshot_date: string
          stay_date: string
        }
        ComputedFields: never
        Insert: {
          establishment_id: string
          gap_pct?: number | null
          max_ttc?: number | null
          median_ttc?: number | null
          min_ttc?: number | null
          my_price_ttc?: number | null
          n?: number
          occupancy?: number | null
          snapshot_date?: string
          stay_date: string
        }
        Update: {
          establishment_id?: string
          gap_pct?: number | null
          max_ttc?: number | null
          median_ttc?: number | null
          min_ttc?: number | null
          my_price_ttc?: number | null
          n?: number
          occupancy?: number | null
          snapshot_date?: string
          stay_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "revenue_benchmark_daily_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "revenue_benchmark_daily_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "revenue_benchmark_daily_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "revenue_benchmark_daily_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      revenue_history_annual: {
        Row: {
          establishment_id: string
          revenue_ht: number
          room_nights: number
          segment: string
          source: string
          year: number
        }
        ComputedFields: never
        Insert: {
          establishment_id: string
          revenue_ht: number
          room_nights: number
          segment: string
          source: string
          year: number
        }
        Update: {
          establishment_id?: string
          revenue_ht?: number
          room_nights?: number
          segment?: string
          source?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "revenue_history_annual_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "revenue_history_annual_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "revenue_history_annual_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "revenue_history_annual_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      revenue_reviews: {
        Row: {
          actions: NonNullable<Json>
          created_at: string
          current_rates: Json | null
          decisions: string | null
          establishment_id: string
          horizon_from: string | null
          horizon_to: string | null
          id: string
          occupancy_snapshot: Json | null
          outcome_review: string | null
          owner_id: string | null
          recommendations: Json | null
          review_date: string
          situation_analysis: string | null
          upcoming_events: string | null
        }
        ComputedFields: never
        Insert: {
          actions?: NonNullable<Json>
          created_at?: string
          current_rates?: Json | null
          decisions?: string | null
          establishment_id: string
          horizon_from?: string | null
          horizon_to?: string | null
          id?: string
          occupancy_snapshot?: Json | null
          outcome_review?: string | null
          owner_id?: string | null
          recommendations?: Json | null
          review_date?: string
          situation_analysis?: string | null
          upcoming_events?: string | null
        }
        Update: {
          actions?: NonNullable<Json>
          created_at?: string
          current_rates?: Json | null
          decisions?: string | null
          establishment_id?: string
          horizon_from?: string | null
          horizon_to?: string | null
          id?: string
          occupancy_snapshot?: Json | null
          outcome_review?: string | null
          owner_id?: string | null
          recommendations?: Json | null
          review_date?: string
          situation_analysis?: string | null
          upcoming_events?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "revenue_reviews_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "revenue_reviews_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "revenue_reviews_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "revenue_reviews_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "revenue_reviews_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      revenue_targets: {
        Row: {
          establishment_id: string
          month: number
          notes: string | null
          target_ht: number
          target_room_nights: number | null
          year: number
        }
        ComputedFields: never
        Insert: {
          establishment_id: string
          month: number
          notes?: string | null
          target_ht: number
          target_room_nights?: number | null
          year: number
        }
        Update: {
          establishment_id?: string
          month?: number
          notes?: string | null
          target_ht?: number
          target_room_nights?: number | null
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "revenue_targets_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "revenue_targets_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "revenue_targets_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "revenue_targets_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      role_permissions: {
        Row: {
          permission: string
          role: Database["public"]["Enums"]["app_role"]
        }
        ComputedFields: never
        Insert: {
          permission: string
          role: Database["public"]["Enums"]["app_role"]
        }
        Update: {
          permission?: string
          role?: Database["public"]["Enums"]["app_role"]
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_permission_fkey"
            columns: ["permission"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["code"]
          },
        ]
      }
      room_allocations: {
        Row: {
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["allocation_kind"]
          maintenance_ticket_id: string | null
          period: unknown
          reason: string | null
          reservation_room_id: string | null
          room_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: Database["public"]["Enums"]["allocation_kind"]
          maintenance_ticket_id?: string | null
          period: unknown
          reason?: string | null
          reservation_room_id?: string | null
          room_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["allocation_kind"]
          maintenance_ticket_id?: string | null
          period?: unknown
          reason?: string | null
          reservation_room_id?: string | null
          room_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "room_allocations_reservation_room_id_fkey"
            columns: ["reservation_room_id"]
            isOneToOne: true
            referencedRelation: "reservation_rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "room_allocations_reservation_room_id_fkey"
            columns: ["reservation_room_id"]
            isOneToOne: true
            referencedRelation: "v_rooming_list"
            referencedColumns: ["reservation_room_id"]
          },
          {
            foreignKeyName: "room_allocations_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "room_allocations_ticket_fk"
            columns: ["maintenance_ticket_id"]
            isOneToOne: false
            referencedRelation: "maintenance_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      room_rates: {
        Row: {
          closed: boolean
          closed_to_arrival: boolean
          closed_to_departure: boolean
          max_price_ttc: number | null
          min_price_ttc: number | null
          min_stay: number | null
          price_ttc: number
          rate_plan_id: string
          room_type_id: string
          source: string
          stay_date: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          closed?: boolean
          closed_to_arrival?: boolean
          closed_to_departure?: boolean
          max_price_ttc?: number | null
          min_price_ttc?: number | null
          min_stay?: number | null
          price_ttc: number
          rate_plan_id: string
          room_type_id: string
          source?: string
          stay_date: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          closed?: boolean
          closed_to_arrival?: boolean
          closed_to_departure?: boolean
          max_price_ttc?: number | null
          min_price_ttc?: number | null
          min_stay?: number | null
          price_ttc?: number
          rate_plan_id?: string
          room_type_id?: string
          source?: string
          stay_date?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "room_rates_rate_plan_id_fkey"
            columns: ["rate_plan_id"]
            isOneToOne: false
            referencedRelation: "rate_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "room_rates_room_type_id_fkey"
            columns: ["room_type_id"]
            isOneToOne: false
            referencedRelation: "room_types"
            referencedColumns: ["id"]
          },
        ]
      }
      room_status: {
        Row: {
          assigned_to: string | null
          hk_status: Database["public"]["Enums"]["hk_status"]
          occupied: boolean
          room_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          hk_status?: Database["public"]["Enums"]["hk_status"]
          occupied?: boolean
          room_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          assigned_to?: string | null
          hk_status?: Database["public"]["Enums"]["hk_status"]
          occupied?: boolean
          room_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "room_status_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "room_status_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: true
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      room_status_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          from_status: Database["public"]["Enums"]["hk_status"] | null
          id: number
          note: string | null
          room_id: string
          source: string
          to_status: Database["public"]["Enums"]["hk_status"]
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          from_status?: Database["public"]["Enums"]["hk_status"] | null
          id?: never
          note?: string | null
          room_id: string
          source?: string
          to_status: Database["public"]["Enums"]["hk_status"]
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          from_status?: Database["public"]["Enums"]["hk_status"] | null
          id?: never
          note?: string | null
          room_id?: string
          source?: string
          to_status?: Database["public"]["Enums"]["hk_status"]
        }
        Relationships: [
          {
            foreignKeyName: "room_status_history_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      room_types: {
        Row: {
          active: boolean
          base_capacity: number
          code: string
          description: string | null
          establishment_id: string
          id: string
          max_capacity: number
          name: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          base_capacity?: number
          code: string
          description?: string | null
          establishment_id: string
          id?: string
          max_capacity?: number
          name: string
          sort_order?: number
        }
        Update: {
          active?: boolean
          base_capacity?: number
          code?: string
          description?: string | null
          establishment_id?: string
          id?: string
          max_capacity?: number
          name?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "room_types_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "room_types_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "room_types_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "room_types_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      rooms: {
        Row: {
          active: boolean
          bathroom_notes: string | null
          bathroom_type: string | null
          bed_description: string | null
          created_at: string
          establishment_id: string
          features: string[]
          floor: string | null
          id: string
          max_capacity: number | null
          name: string | null
          notes: string | null
          number: string
          price_category: string | null
          price_coefficient: number
          room_type_id: string
          sellable: boolean
          shared_bathroom_with: string | null
          sort_order: number
          surface_m2: number | null
          view_label: string | null
          website_url: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          bathroom_notes?: string | null
          bathroom_type?: string | null
          bed_description?: string | null
          created_at?: string
          establishment_id: string
          features?: string[]
          floor?: string | null
          id?: string
          max_capacity?: number | null
          name?: string | null
          notes?: string | null
          number: string
          price_category?: string | null
          price_coefficient?: number
          room_type_id: string
          sellable?: boolean
          shared_bathroom_with?: string | null
          sort_order?: number
          surface_m2?: number | null
          view_label?: string | null
          website_url?: string | null
        }
        Update: {
          active?: boolean
          bathroom_notes?: string | null
          bathroom_type?: string | null
          bed_description?: string | null
          created_at?: string
          establishment_id?: string
          features?: string[]
          floor?: string | null
          id?: string
          max_capacity?: number | null
          name?: string | null
          notes?: string | null
          number?: string
          price_category?: string | null
          price_coefficient?: number
          room_type_id?: string
          sellable?: boolean
          shared_bathroom_with?: string | null
          sort_order?: number
          surface_m2?: number | null
          view_label?: string | null
          website_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rooms_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rooms_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "rooms_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "rooms_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "rooms_room_type_id_fkey"
            columns: ["room_type_id"]
            isOneToOne: false
            referencedRelation: "room_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rooms_shared_bathroom_with_fkey"
            columns: ["shared_bathroom_with"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      seasons: {
        Row: {
          end_date: string
          establishment_id: string
          id: string
          level: string
          max_price_ttc: number | null
          min_price_ttc: number | null
          name: string
          notes: string | null
          price_factor: number
          start_date: string
        }
        ComputedFields: never
        Insert: {
          end_date: string
          establishment_id: string
          id?: string
          level: string
          max_price_ttc?: number | null
          min_price_ttc?: number | null
          name: string
          notes?: string | null
          price_factor?: number
          start_date: string
        }
        Update: {
          end_date?: string
          establishment_id?: string
          id?: string
          level?: string
          max_price_ttc?: number | null
          min_price_ttc?: number | null
          name?: string
          notes?: string | null
          price_factor?: number
          start_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "seasons_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seasons_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "seasons_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "seasons_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      settings: {
        Row: {
          description: string | null
          establishment_id: string
          key: string
          updated_at: string
          updated_by: string | null
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          description?: string | null
          establishment_id: string
          key: string
          updated_at?: string
          updated_by?: string | null
          value: NonNullable<Json>
        }
        Update: {
          description?: string | null
          establishment_id?: string
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "settings_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "settings_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "settings_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "settings_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_invoices: {
        Row: {
          accounting_month: string | null
          amount_ht: number | null
          amount_paid: number
          amount_ttc: number | null
          amount_vat: number | null
          category_id: string | null
          created_at: string
          description: string | null
          due_date: string | null
          establishment_id: string
          event_id: string | null
          extracted: Json | null
          extraction_confidence: number | null
          extraction_engine: string | null
          file_mime: string
          file_path: string
          file_sha256: string
          id: string
          invoice_date: string | null
          invoice_number: string | null
          maintenance_ticket_id: string | null
          paid: boolean
          paid_on: string | null
          payment_method: string | null
          rejection_reason: string | null
          status: Database["public"]["Enums"]["supplier_invoice_status"]
          supplier_id: string | null
          updated_at: string
          uploaded_by: string | null
          validated_at: string | null
          validated_by: string | null
        }
        ComputedFields: never
        Insert: {
          accounting_month?: string | null
          amount_ht?: number | null
          amount_paid?: number
          amount_ttc?: number | null
          amount_vat?: number | null
          category_id?: string | null
          created_at?: string
          description?: string | null
          due_date?: string | null
          establishment_id: string
          event_id?: string | null
          extracted?: Json | null
          extraction_confidence?: number | null
          extraction_engine?: string | null
          file_mime: string
          file_path: string
          file_sha256: string
          id?: string
          invoice_date?: string | null
          invoice_number?: string | null
          maintenance_ticket_id?: string | null
          paid?: boolean
          paid_on?: string | null
          payment_method?: string | null
          rejection_reason?: string | null
          status?: Database["public"]["Enums"]["supplier_invoice_status"]
          supplier_id?: string | null
          updated_at?: string
          uploaded_by?: string | null
          validated_at?: string | null
          validated_by?: string | null
        }
        Update: {
          accounting_month?: string | null
          amount_ht?: number | null
          amount_paid?: number
          amount_ttc?: number | null
          amount_vat?: number | null
          category_id?: string | null
          created_at?: string
          description?: string | null
          due_date?: string | null
          establishment_id?: string
          event_id?: string | null
          extracted?: Json | null
          extraction_confidence?: number | null
          extraction_engine?: string | null
          file_mime?: string
          file_path?: string
          file_sha256?: string
          id?: string
          invoice_date?: string | null
          invoice_number?: string | null
          maintenance_ticket_id?: string | null
          paid?: boolean
          paid_on?: string | null
          payment_method?: string | null
          rejection_reason?: string | null
          status?: Database["public"]["Enums"]["supplier_invoice_status"]
          supplier_id?: string | null
          updated_at?: string
          uploaded_by?: string | null
          validated_at?: string | null
          validated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "supplier_invoices_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "expense_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "supplier_invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "supplier_invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "supplier_invoices_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_invoices_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "v_event_balance"
            referencedColumns: ["event_id"]
          },
          {
            foreignKeyName: "supplier_invoices_maintenance_ticket_id_fkey"
            columns: ["maintenance_ticket_id"]
            isOneToOne: false
            referencedRelation: "maintenance_tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_invoices_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_invoices_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_invoices_validated_by_fkey"
            columns: ["validated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          active: boolean
          address_line: string | null
          city: string | null
          contact_name: string | null
          created_at: string
          default_category_id: string | null
          email: string | null
          establishment_id: string
          iban_last4: string | null
          id: string
          kind: string
          name: string
          notes: string | null
          phone: string | null
          postal_code: string | null
          rates_notes: string | null
          siret: string | null
          vat_number: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          address_line?: string | null
          city?: string | null
          contact_name?: string | null
          created_at?: string
          default_category_id?: string | null
          email?: string | null
          establishment_id: string
          iban_last4?: string | null
          id?: string
          kind?: string
          name: string
          notes?: string | null
          phone?: string | null
          postal_code?: string | null
          rates_notes?: string | null
          siret?: string | null
          vat_number?: string | null
        }
        Update: {
          active?: boolean
          address_line?: string | null
          city?: string | null
          contact_name?: string | null
          created_at?: string
          default_category_id?: string | null
          email?: string | null
          establishment_id?: string
          iban_last4?: string | null
          id?: string
          kind?: string
          name?: string
          notes?: string | null
          phone?: string | null
          postal_code?: string | null
          rates_notes?: string | null
          siret?: string | null
          vat_number?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "suppliers_cat_fk"
            columns: ["default_category_id"]
            isOneToOne: false
            referencedRelation: "expense_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "suppliers_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "suppliers_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "suppliers_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "suppliers_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      user_permission_overrides: {
        Row: {
          granted: boolean
          permission: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          granted: boolean
          permission: string
          user_id: string
        }
        Update: {
          granted?: boolean
          permission?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_permission_overrides_permission_fkey"
            columns: ["permission"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "user_permission_overrides_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          granted_at: string
          granted_by: string | null
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          granted_at?: string
          granted_by?: string | null
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          granted_at?: string
          granted_by?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_roles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      v_budget_monthly: {
        Row: {
          amount_ht: number | null
          establishment_id: string | null
          label: string | null
          line_code: string | null
          line_kind: string | null
          month: string | null
          version: string | null
          year: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "budgets_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budgets_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "budgets_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "budgets_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      v_budget_overruns: {
        Row: {
          budget: number | null
          code: string | null
          ecart: number | null
          establishment_id: string | null
          month: string | null
          name: string | null
          realise: number | null
          seuil: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_cash_in: {
        Row: {
          activity: string | null
          amount_ttc: number | null
          establishment_id: string | null
          month: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "payments_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "payments_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "payments_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      v_event_balance: {
        Row: {
          balance: number | null
          establishment_id: string | null
          event_id: string | null
          invoiced_ttc: number | null
          next_due_date: string | null
          paid: number | null
          reference: string | null
          signed_ttc: number | null
          status: Database["public"]["Enums"]["event_status"] | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "events_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "events_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "events_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      v_expenses_monthly: {
        Row: {
          amount_ht: number | null
          behavior: string | null
          category_id: string | null
          code: string | null
          controllable: boolean | null
          establishment_id: string | null
          month: string | null
          name: string | null
          source: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_invoice_balance: {
        Row: {
          due_date: string | null
          invoice_id: string | null
          issue_date: string | null
          kind: Database["public"]["Enums"]["invoice_kind"] | null
          number: string | null
          paid: number | null
          payment_status: string | null
          remaining: number | null
          total_ttc: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_invoice_status: {
        Row: {
          company_id: string | null
          contact_id: string | null
          due_date: string | null
          establishment_id: string | null
          event_id: string | null
          guest_id: string | null
          invoice_id: string | null
          issue_date: string | null
          kind: Database["public"]["Enums"]["invoice_kind"] | null
          number: string | null
          paid: number | null
          payment_status: string | null
          remaining: number | null
          reservation_id: string | null
          sent_at: string | null
          status: Database["public"]["Enums"]["invoice_status"] | null
          total_ttc: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "invoices_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "invoices_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "v_event_balance"
            referencedColumns: ["event_id"]
          },
          {
            foreignKeyName: "invoices_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["guest_id"]
          },
          {
            foreignKeyName: "invoices_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "v_reservation_balance"
            referencedColumns: ["reservation_id"]
          },
          {
            foreignKeyName: "invoices_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "v_rooming_list"
            referencedColumns: ["reservation_id"]
          },
        ]
      }
      v_kpi_daily: {
        Row: {
          adr_ht: number | null
          dow: number | null
          establishment_id: string | null
          n1_occupancy: number | null
          n1_revenue_ht: number | null
          n1_rooms_available: number | null
          n1_rooms_sold: number | null
          occupancy: number | null
          revpar_ht: number | null
          room_revenue_ht: number | null
          rooms_available: number | null
          rooms_sold: number | null
          stay_date: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_operating_account: {
        Row: {
          autres_revenus: number | null
          ca_boissons: number | null
          ca_hebergement: number | null
          ca_mariages: number | null
          ca_petit_dejeuner: number | null
          ca_restauration: number | null
          ca_seminaires: number | null
          charges_fixes: number | null
          charges_maitrisables: number | null
          charges_variables: number | null
          establishment_id: string | null
          marge_sur_couts_variables: number | null
          month: string | null
          resultat_operationnel: number | null
          total_ca_ht: number | null
          total_charges: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_reservation_balance: {
        Row: {
          balance: number | null
          deposit_missing: number | null
          deposit_required: number | null
          establishment_id: string | null
          number: string | null
          paid: number | null
          reservation_id: string | null
          total_ttc: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "reservations_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "reservations_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "reservations_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      v_revenue_calendar: {
        Row: {
          adr_ht: number | null
          demand_level_reco: string | null
          dow: number | null
          establishment_id: string | null
          events: string | null
          max_event_impact: Database["public"]["Enums"]["impact_level"] | null
          occupancy: number | null
          pending_recos: number | null
          recommended_avg_ttc: number | null
          room_revenue_ht: number | null
          rooms_available: number | null
          rooms_sold: number | null
          season: string | null
          stay_date: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_revenue_invoiced: {
        Row: {
          activity: Database["public"]["Enums"]["revenue_activity"] | null
          amount_ht: number | null
          establishment_id: string | null
          month: string | null
          nature: Database["public"]["Enums"]["revenue_nature"] | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      v_revenue_invoiced_net: {
        Row: {
          activity: Database["public"]["Enums"]["revenue_activity"] | null
          amount_ht: number | null
          establishment_id: string | null
          month: string | null
          nature: Database["public"]["Enums"]["revenue_nature"] | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      v_room_revenue_daily: {
        Row: {
          establishment_id: string | null
          realized: boolean | null
          revenue_ht: number | null
          revenue_ttc: number | null
          rooms_sold: number | null
          stay_date: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "reservations_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "reservations_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "reservations_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
        ]
      }
      v_rooming_list: {
        Row: {
          adults: number | null
          arrival_date: string | null
          children: number | null
          departure_date: string | null
          eta: string | null
          first_name: string | null
          group_id: string | null
          guest_id: string | null
          last_name: string | null
          nightly_rate_ttc: number | null
          number: string | null
          occupant_name: string | null
          reservation_id: string | null
          reservation_room_id: string | null
          room_id: string | null
          room_name: string | null
          room_number: string | null
          special_requests: string | null
          status: Database["public"]["Enums"]["reservation_status"] | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "reservation_rooms_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      v_supplier_invoice_status: {
        Row: {
          accounting_month: string | null
          amount_ht: number | null
          amount_paid: number | null
          amount_ttc: number | null
          due_date: string | null
          establishment_id: string | null
          id: string | null
          invoice_date: string | null
          invoice_number: string | null
          payment_status: string | null
          remaining: number | null
          status: Database["public"]["Enums"]["supplier_invoice_status"] | null
          supplier_id: string | null
        }
        ComputedFields: never
        Insert: {
          accounting_month?: string | null
          amount_ht?: number | null
          amount_paid?: number | null
          amount_ttc?: number | null
          due_date?: string | null
          establishment_id?: string | null
          id?: string | null
          invoice_date?: string | null
          invoice_number?: string | null
          payment_status?: never
          remaining?: never
          status?: Database["public"]["Enums"]["supplier_invoice_status"] | null
          supplier_id?: string | null
        }
        Update: {
          accounting_month?: string | null
          amount_ht?: number | null
          amount_paid?: number | null
          amount_ttc?: number | null
          due_date?: string | null
          establishment_id?: string | null
          id?: string | null
          invoice_date?: string | null
          invoice_number?: string | null
          payment_status?: never
          remaining?: never
          status?: Database["public"]["Enums"]["supplier_invoice_status"] | null
          supplier_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "supplier_invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "establishments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_kpi_daily"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "supplier_invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_operating_account"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "supplier_invoices_establishment_id_fkey"
            columns: ["establishment_id"]
            isOneToOne: false
            referencedRelation: "v_revenue_calendar"
            referencedColumns: ["establishment_id"]
          },
          {
            foreignKeyName: "supplier_invoices_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      accept_quote: {
        Args: {
          p_quote: string
          p_signature_provider?: string
          p_signature_ref?: string
        }
        Returns: undefined
      }
      accept_quote_apply: {
        Args: {
          p_quote: string
          p_signature_provider?: string
          p_signature_ref?: string
        }
        Returns: undefined
      }
      accept_quote_online: {
        Args: {
          p_ip: string
          p_name: string
          p_role: string
          p_token_hash: string
          p_user_agent: string
        }
        Returns: Json
      }
      activity_margins: {
        Args: { p_est?: string; p_year: number }
        Returns: {
          axis: string
          ca_ht: number
          couts_directs: number
          month: string
        }[]
      }
      ai_available: { Args: Record<PropertyKey, never>; Returns: boolean }
      anonymize_contact: {
        Args: { p_contact: string; p_reason: string }
        Returns: undefined
      }
      anonymize_expired: { Args: Record<PropertyKey, never>; Returns: number }
      anonymize_guest: {
        Args: { p_guest: string; p_reason: string }
        Returns: undefined
      }
      apply_room_move: {
        Args: { p_new: string; p_old: string; p_res: string }
        Returns: undefined
      }
      apply_season_grid: {
        Args: { p_from: string; p_overwrite_manual?: boolean; p_to: string }
        Returns: number
      }
      auto_close_previous_day: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      automation_enabled: {
        Args: { p_code: string; p_est: string }
        Returns: boolean
      }
      automation_param: {
        Args: {
          p_code: string
          p_default: number
          p_est: string
          p_key: string
        }
        Returns: number
      }
      bootstrap_admin: { Args: { p_email: string }; Returns: undefined }
      budget_axis: { Args: { p_code: string }; Returns: string }
      budget_board: { Args: { p_year: number }; Returns: Json }
      build_function_sheet: { Args: { p_event: string }; Returns: Json }
      cancel_room_move: { Args: { p_rr: string }; Returns: undefined }
      catalog_price: {
        Args: { p_date: string; p_item: string; p_price_list_code: string }
        Returns: number
      }
      change_room: {
        Args: {
          p_from: string
          p_rate?: number
          p_reason?: string
          p_res: string
          p_room: string
        }
        Returns: Json
      }
      channel_board: { Args: Record<PropertyKey, never>; Returns: Json }
      channel_nights: {
        Args: { p_channel: string; p_from: string; p_to: string }
        Returns: {
          base_units: number
          confirmed: number
          desired: number
          reason: string
          stay_date: string
        }[]
      }
      channel_rate_nights: {
        Args: { p_channel: string; p_from: string; p_to: string }
        Returns: {
          closed: boolean
          cta: boolean
          ctd: boolean
          min_stay: number
          price: number
          room_type_id: string
          site_price: number
          stay_date: string
          todo: boolean
        }[]
      }
      close_day: {
        Args: {
          p_automatic?: boolean
          p_card_terminal?: number
          p_cash_counted?: number
          p_cash_float?: number
          p_date: string
          p_est?: string
          p_force?: boolean
          p_notes?: string
        }
        Returns: string
      }
      competitor_benchmark: {
        Args: { p_date: string; p_est: string }
        Returns: {
          max_ttc: number
          median_ttc: number
          min_ttc: number
          n: number
        }[]
      }
      confirm_channel_nights: {
        Args: { p_channel: string; p_from: string; p_to: string }
        Returns: undefined
      }
      confirm_channel_rates: {
        Args: {
          p_channel: string
          p_from: string
          p_room_type: string
          p_to: string
        }
        Returns: number
      }
      confirm_room_move: { Args: { p_rr: string }; Returns: undefined }
      create_credit_note: {
        Args: { p_invoice: string; p_reason: string }
        Returns: string
      }
      create_deposit_invoice: { Args: { p_schedule: string }; Returns: string }
      create_final_event_invoice: { Args: { p_event: string }; Returns: string }
      create_invoice_from_reservation: {
        Args: { p_folio?: string; p_res: string }
        Returns: string
      }
      create_quote_from_event: {
        Args: { p_event: string; p_price_list?: string }
        Returns: string
      }
      create_quote_from_template: {
        Args: { p_event: string; p_guests?: number; p_template: string }
        Returns: string
      }
      create_quote_link: { Args: { p_quote: string }; Returns: string }
      current_segments: {
        Args: { p_res: string }
        Returns: {
          adults: number
          arrival_date: string
          children: number
          created_at: string
          departure_date: string
          id: string
          move_reason: string | null
          moved_at: string | null
          nightly_rate_ttc: number
          occupant_name: string | null
          reservation_id: string
          room_id: string | null
          room_type_id: string
          vat_rate: number
        }[]
        SetofOptions: {
          from: "*"
          to: "reservation_rooms"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      day_close_checks: {
        Args: { p_date: string; p_est?: string }
        Returns: {
          code: string
          detail: string
          label: string
          reservation_id: string
          severity: string
        }[]
      }
      day_close_report: {
        Args: { p_date: string; p_est?: string }
        Returns: Json
      }
      day_is_closed: {
        Args: { p_date: string; p_est: string }
        Returns: boolean
      }
      decide_recommendation: {
        Args: {
          p_accept: boolean
          p_comment?: string
          p_id: string
          p_override_price?: number
        }
        Returns: undefined
      }
      delete_folio: { Args: { p_id: string }; Returns: undefined }
      discard_draft_invoice: { Args: { p_invoice: string }; Returns: undefined }
      duplicate_reservation: {
        Args: { p_arrival?: string; p_departure?: string; p_id: string }
        Returns: string
      }
      ereporting: { Args: { p_from: string; p_to: string }; Returns: Json }
      event_margin: { Args: { p_event: string }; Returns: Json }
      export_contact_data: { Args: { p_contact: string }; Returns: Json }
      export_guest_data: { Args: { p_guest: string }; Returns: Json }
      fr_vat: { Args: { p_siren: string }; Returns: string }
      generate_event_tasks: { Args: { p_event: string }; Returns: number }
      generate_function_sheet: { Args: { p_event: string }; Returns: number }
      generate_pricing_recommendations: {
        Args: { p_from?: string; p_to?: string }
        Returns: number
      }
      grid_price: { Args: { p_date: string; p_rule: string }; Returns: number }
      has_perm: { Args: { p_code: string }; Returns: boolean }
      has_role: {
        Args: { p_role: Database["public"]["Enums"]["app_role"] }
        Returns: boolean
      }
      housekeeping_board: {
        Args: { p_date?: string }
        Returns: {
          arrival_today: boolean
          assigned_to: string
          departure_today: boolean
          eta: string
          etd: string
          hk_status: Database["public"]["Enums"]["hk_status"]
          occupied: boolean
          out_of_order: boolean
          priority: number
          room_id: string
          room_name: string
          room_number: string
          stayover: boolean
          task_id: string
          task_status: Database["public"]["Enums"]["task_status"]
        }[]
      }
      integrate_channel_message: {
        Args: { p_message: string; p_room: string }
        Returns: Json
      }
      invoice_alive: { Args: { p_invoice: string }; Returns: boolean }
      invoice_missing: { Args: { p_invoice: string }; Returns: string[] }
      issue_invoice: { Args: { p_invoice: string }; Returns: string }
      jsonb_redact: { Args: { j: Json; p_keys: string[] }; Returns: Json }
      kpi_period: {
        Args: { p_establishment: string; p_from: string; p_to: string }
        Returns: Json
      }
      log_event: {
        Args: {
          p_action: string
          p_context?: Json
          p_record?: string
          p_table?: string
        }
        Returns: undefined
      }
      mark_quote_sent: { Args: { p_quote: string }; Returns: string }
      mfa_ok: { Args: Record<PropertyKey, never>; Returns: boolean }
      mfa_status: {
        Args: Record<PropertyKey, never>
        Returns: {
          enabled: boolean
          user_id: string
        }[]
      }
      move_account_lines: {
        Args: {
          p_folio?: string
          p_lines: Json
          p_res: string
          p_target?: string
        }
        Returns: number
      }
      my_permissions: { Args: Record<PropertyKey, never>; Returns: string[] }
      my_profile_active: { Args: Record<PropertyKey, never>; Returns: boolean }
      my_reference_price: {
        Args: { p_date: string; p_est: string }
        Returns: number
      }
      next_document_number: {
        Args: { p_date?: string; p_establishment: string; p_series: string }
        Returns: string
      }
      notify: {
        Args: {
          p_body: string
          p_dedupe: string
          p_est: string
          p_id: string
          p_kind: string
          p_role: Database["public"]["Enums"]["app_role"]
          p_sev: string
          p_table: string
          p_title: string
        }
        Returns: boolean
      }
      portfolio_deposits: { Args: { p_year: number }; Returns: number }
      portfolio_lines: {
        Args: { p_est?: string; p_year: number }
        Returns: {
          amount_ht: number
          axis: string
          month: string
          stage: string
        }[]
      }
      purge_audit_logs: { Args: { p_before: string }; Returns: number }
      rate_board: {
        Args: { p_from: string; p_room_type: string; p_to: string }
        Returns: Json
      }
      rate_calendar: {
        Args: { p_from: string; p_to: string }
        Returns: {
          applied_price: number
          applied_source: string
          capacity: number
          comp_median: number
          event_impact: string
          events: string
          grid_price: number
          lead_days: number
          occupancy: number
          reco_id: string
          reco_reason: string
          recommended_price: number
          rooms_sold: number
          season: string
          season_level: string
          status: string
          status_reason: string
          stay_date: string
          weekend: boolean
        }[]
      }
      rate_history: {
        Args: { p_date: string }
        Returns: {
          action: string
          actor: string
          new_price: number
          occurred_at: string
          old_price: number
          rate_plan: string
          source: string
        }[]
      }
      recompute_invoice: { Args: { p_inv: string }; Returns: undefined }
      recompute_quote: { Args: { p_quote: string }; Returns: undefined }
      record_channel_check: { Args: { p_channel: string }; Returns: undefined }
      record_invoice_send: {
        Args: {
          p_channel: string
          p_invoice: string
          p_note?: string
          p_to?: string
        }
        Returns: undefined
      }
      redact_audit: {
        Args: {
          p_fk: string
          p_keys: string[]
          p_person: string
          p_tables: string[]
        }
        Returns: undefined
      }
      refresh_benchmark: { Args: Record<PropertyKey, never>; Returns: number }
      release_invoiced_lines: {
        Args: { p_invoice: string }
        Returns: undefined
      }
      reopen_day: {
        Args: { p_date: string; p_reason: string }
        Returns: undefined
      }
      reservation_account: { Args: { p_res: string }; Returns: Json }
      reservation_holds_inventory: {
        Args: { s: Database["public"]["Enums"]["reservation_status"] }
        Returns: boolean
      }
      retention_candidates: {
        Args: Record<PropertyKey, never>
        Returns: {
          id: string
          kind: string
          last_activity: string
          name: string
        }[]
      }
      retention_weekly_check: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      rev_axis: {
        Args: { p_activity: string; p_nature: string }
        Returns: string
      }
      revise_quote: { Args: { p_quote: string }; Returns: string }
      rm_dashboard: { Args: { p_year: number }; Returns: Json }
      rm_target_alerts: { Args: Record<PropertyKey, never>; Returns: number }
      room_capacity: {
        Args: { p_date: string; p_room_type: string }
        Returns: number
      }
      room_status_log: {
        Args: { p_limit?: number; p_room: string }
        Returns: {
          changed_at: string
          from_status: Database["public"]["Enums"]["hk_status"]
          note: string
          source: string
          to_status: Database["public"]["Enums"]["hk_status"]
          who: string
        }[]
      }
      rooms_sold: {
        Args: { p_date: string; p_room_type: string }
        Returns: number
      }
      run_all_daily_automations: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      run_automations_now: { Args: Record<PropertyKey, never>; Returns: Json }
      run_daily_automations: { Args: { p_est: string }; Returns: Json }
      save_folio: {
        Args: { p_id: string; p_name: string; p_payer: Json; p_res: string }
        Returns: string
      }
      save_month_charges: {
        Args: { p_done: boolean; p_est: string; p_lines: Json; p_month: string }
        Returns: undefined
      }
      save_quote_template: { Args: { p: Json }; Returns: string }
      save_reservation: { Args: { p: Json }; Returns: string }
      set_channel_off_sale: {
        Args: {
          p_channel: string
          p_from: string
          p_off: boolean
          p_to: string
        }
        Returns: undefined
      }
      set_channel_rate_plan: {
        Args: { p_channel: string; p_plan: string }
        Returns: undefined
      }
      set_einvoice_status: {
        Args: {
          p_invoice: string
          p_platform?: string
          p_ref?: string
          p_status: string
        }
        Returns: undefined
      }
      set_room_status: {
        Args: {
          p_date?: string
          p_note?: string
          p_room: string
          p_status: Database["public"]["Enums"]["hk_status"]
        }
        Returns: undefined
      }
      split_charge: {
        Args: { p_id: string; p_parts: number }
        Returns: undefined
      }
      spread_budget: {
        Args: { p_budget: string; p_weights?: number[] }
        Returns: undefined
      }
      submit_lead: { Args: { p: Json; p_ip_hash: string }; Returns: Json }
      supplier_invoice_duplicates: {
        Args: { p_id: string }
        Returns: {
          amount_ttc: number
          id: string
          invoice_date: string
          invoice_number: string
          reason: string
        }[]
      }
      sync_reservation_room: { Args: { p_rr_id: string }; Returns: undefined }
      sync_tourist_tax: { Args: { p_res: string }; Returns: undefined }
      take_otb_snapshot: { Args: { p_days?: number }; Returns: number }
      valid_siret: { Args: { p: string }; Returns: boolean }
      validate_supplier_invoice: { Args: { p_id: string }; Returns: undefined }
    }
    Enums: {
      allocation_kind: "reservation" | "hors_service"
      app_role:
        | "admin"
        | "direction"
        | "reception"
        | "commercial"
        | "housekeeping"
        | "technique"
        | "finance"
      contact_category:
        | "prospect_mariage"
        | "client_mariage"
        | "prospect_seminaire"
        | "client_seminaire"
        | "entreprise"
        | "agence"
        | "partenaire"
        | "prestataire"
        | "particulier"
      event_status:
        | "demande"
        | "option"
        | "confirme"
        | "en_cours"
        | "termine"
        | "annule"
        | "perdu"
      group_status: "tentative" | "definitif" | "annule" | "termine"
      hk_status:
        | "a_nettoyer"
        | "en_cours"
        | "nettoyee"
        | "controlee"
        | "prete"
        | "bloquee"
      impact_level: "faible" | "moyen" | "fort" | "tres_fort"
      invoice_kind:
        | "facture"
        | "acompte"
        | "intermediaire"
        | "finale"
        | "avoir"
        | "proforma"
      invoice_status: "brouillon" | "emise"
      pipeline_stage:
        | "nouveau"
        | "demande_recue"
        | "qualification"
        | "visite_programmee"
        | "devis_envoye"
        | "relance"
        | "negociation"
        | "option"
        | "confirme"
        | "perdu"
        | "termine"
      quote_status:
        | "brouillon"
        | "envoye"
        | "accepte"
        | "refuse"
        | "expire"
        | "remplace"
      rate_kind:
        | "flexible"
        | "non_remboursable"
        | "direct"
        | "ota"
        | "groupe"
        | "entreprise"
        | "promotionnel"
      reco_status: "en_attente" | "acceptee" | "refusee" | "expiree"
      reservation_status:
        | "demande"
        | "option"
        | "confirmee"
        | "en_sejour"
        | "terminee"
        | "annulee"
        | "no_show"
      revenue_activity:
        | "hebergement"
        | "mariage"
        | "seminaire"
        | "evenement_prive"
        | "autre"
      revenue_nature:
        | "hebergement"
        | "petit_dejeuner"
        | "restauration"
        | "boissons"
        | "location_espace"
        | "privatisation"
        | "materiel"
        | "activite"
        | "prestation"
        | "taxe_sejour"
        | "frais"
        | "autre"
      supplier_invoice_status:
        | "depose"
        | "extrait"
        | "a_valider"
        | "valide"
        | "rejete"
      task_status: "a_faire" | "en_cours" | "fait" | "controle" | "annule"
      ticket_status: "a_traiter" | "en_cours" | "en_attente" | "termine"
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
    Enums: {
      allocation_kind: ["reservation", "hors_service"],
      app_role: [
        "admin",
        "direction",
        "reception",
        "commercial",
        "housekeeping",
        "technique",
        "finance",
      ],
      contact_category: [
        "prospect_mariage",
        "client_mariage",
        "prospect_seminaire",
        "client_seminaire",
        "entreprise",
        "agence",
        "partenaire",
        "prestataire",
        "particulier",
      ],
      event_status: [
        "demande",
        "option",
        "confirme",
        "en_cours",
        "termine",
        "annule",
        "perdu",
      ],
      group_status: ["tentative", "definitif", "annule", "termine"],
      hk_status: [
        "a_nettoyer",
        "en_cours",
        "nettoyee",
        "controlee",
        "prete",
        "bloquee",
      ],
      impact_level: ["faible", "moyen", "fort", "tres_fort"],
      invoice_kind: [
        "facture",
        "acompte",
        "intermediaire",
        "finale",
        "avoir",
        "proforma",
      ],
      invoice_status: ["brouillon", "emise"],
      pipeline_stage: [
        "nouveau",
        "demande_recue",
        "qualification",
        "visite_programmee",
        "devis_envoye",
        "relance",
        "negociation",
        "option",
        "confirme",
        "perdu",
        "termine",
      ],
      quote_status: [
        "brouillon",
        "envoye",
        "accepte",
        "refuse",
        "expire",
        "remplace",
      ],
      rate_kind: [
        "flexible",
        "non_remboursable",
        "direct",
        "ota",
        "groupe",
        "entreprise",
        "promotionnel",
      ],
      reco_status: ["en_attente", "acceptee", "refusee", "expiree"],
      reservation_status: [
        "demande",
        "option",
        "confirmee",
        "en_sejour",
        "terminee",
        "annulee",
        "no_show",
      ],
      revenue_activity: [
        "hebergement",
        "mariage",
        "seminaire",
        "evenement_prive",
        "autre",
      ],
      revenue_nature: [
        "hebergement",
        "petit_dejeuner",
        "restauration",
        "boissons",
        "location_espace",
        "privatisation",
        "materiel",
        "activite",
        "prestation",
        "taxe_sejour",
        "frais",
        "autre",
      ],
      supplier_invoice_status: [
        "depose",
        "extrait",
        "a_valider",
        "valide",
        "rejete",
      ],
      task_status: ["a_faire", "en_cours", "fait", "controle", "annule"],
      ticket_status: ["a_traiter", "en_cours", "en_attente", "termine"],
    },
  },
} as const
