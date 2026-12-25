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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      asana_tasks: {
        Row: {
          answer: string
          customer: string | null
          first_seen: string
          last_checked: string
          loaded_at: string
          mail_date: string | null
          poster: string | null
          project: string
          reason: string
          result: string
          search_text: string
          source_doc: string | null
          status: string
          task_id: string
          title: string
        }
        Insert: {
          answer?: string
          customer?: string | null
          first_seen: string
          last_checked: string
          loaded_at?: string
          mail_date?: string | null
          poster?: string | null
          project?: string
          reason?: string
          result?: string
          search_text?: string
          source_doc?: string | null
          status: string
          task_id: string
          title: string
        }
        Update: {
          answer?: string
          customer?: string | null
          first_seen?: string
          last_checked?: string
          loaded_at?: string
          mail_date?: string | null
          poster?: string | null
          project?: string
          reason?: string
          result?: string
          search_text?: string
          source_doc?: string | null
          status?: string
          task_id?: string
          title?: string
        }
        Relationships: []
      }
      contracts: {
        Row: {
          amount: number | null
          auto_renew: boolean
          billing_note: string | null
          contract_no: string | null
          contract_type: string | null
          contractor: string | null
          created_at: string
          customer_id: string | null
          description: string | null
          end_date: string | null
          end_user: string | null
          id: string
          note: string | null
          period_text: string | null
          products: string | null
          sales_rep_id: string | null
          sales_team: string | null
          source: string
          start_date: string | null
          updated_at: string
        }
        Insert: {
          amount?: number | null
          auto_renew?: boolean
          billing_note?: string | null
          contract_no?: string | null
          contract_type?: string | null
          contractor?: string | null
          created_at?: string
          customer_id?: string | null
          description?: string | null
          end_date?: string | null
          end_user?: string | null
          id?: string
          note?: string | null
          period_text?: string | null
          products?: string | null
          sales_rep_id?: string | null
          sales_team?: string | null
          source?: string
          start_date?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number | null
          auto_renew?: boolean
          billing_note?: string | null
          contract_no?: string | null
          contract_type?: string | null
          contractor?: string | null
          created_at?: string
          customer_id?: string | null
          description?: string | null
          end_date?: string | null
          end_user?: string | null
          id?: string
          note?: string | null
          period_text?: string | null
          products?: string | null
          sales_rep_id?: string | null
          sales_team?: string | null
          source?: string
          start_date?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contracts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_sales_rep_id_fkey"
            columns: ["sales_rep_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_contacts: {
        Row: {
          created_at: string
          customer_id: string
          email: string | null
          id: string
          is_active: boolean
          is_primary: boolean
          name: string
          note: string | null
          organization: string | null
          phone: string | null
          source: string
          title: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          customer_id: string
          email?: string | null
          id?: string
          is_active?: boolean
          is_primary?: boolean
          name: string
          note?: string | null
          organization?: string | null
          phone?: string | null
          source?: string
          title?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          email?: string | null
          id?: string
          is_active?: boolean
          is_primary?: boolean
          name?: string
          note?: string | null
          organization?: string | null
          phone?: string | null
          source?: string
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_contacts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_credentials: {
        Row: {
          created_at: string
          created_by: string | null
          customer_id: string
          id: string
          label: string
          note: string | null
          password_enc: string | null
          system_id: string | null
          updated_at: string
          username_enc: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          customer_id: string
          id?: string
          label: string
          note?: string | null
          password_enc?: string | null
          system_id?: string | null
          updated_at?: string
          username_enc?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          customer_id?: string
          id?: string
          label?: string
          note?: string | null
          password_enc?: string | null
          system_id?: string | null
          updated_at?: string
          username_enc?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_credentials_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_credentials_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_credentials_system_id_fkey"
            columns: ["system_id"]
            isOneToOne: false
            referencedRelation: "customer_systems"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_systems: {
        Row: {
          business_name: string | null
          cpu: string | null
          created_at: string
          customer_id: string
          dump_path: string | null
          edition: string | null
          environment: string | null
          hostname: string | null
          id: string
          install_path: string | null
          ip_enc: string | null
          java_version: string | null
          license_count: number | null
          log_path: string | null
          memory: string | null
          note: string | null
          os: string | null
          product: string
          source: string
          updated_at: string
          version: string | null
        }
        Insert: {
          business_name?: string | null
          cpu?: string | null
          created_at?: string
          customer_id: string
          dump_path?: string | null
          edition?: string | null
          environment?: string | null
          hostname?: string | null
          id?: string
          install_path?: string | null
          ip_enc?: string | null
          java_version?: string | null
          license_count?: number | null
          log_path?: string | null
          memory?: string | null
          note?: string | null
          os?: string | null
          product: string
          source?: string
          updated_at?: string
          version?: string | null
        }
        Update: {
          business_name?: string | null
          cpu?: string | null
          created_at?: string
          customer_id?: string
          dump_path?: string | null
          edition?: string | null
          environment?: string | null
          hostname?: string | null
          id?: string
          install_path?: string | null
          ip_enc?: string | null
          java_version?: string | null
          license_count?: number | null
          log_path?: string | null
          memory?: string | null
          note?: string | null
          os?: string | null
          product?: string
          source?: string
          updated_at?: string
          version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_systems_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          address: string | null
          annual_amount: number | null
          business_scope: string | null
          business_unit: string | null
          contact_temperament: string | null
          created_at: string
          ended_on: string | null
          ended_reason: string | null
          extra_requirements: string | null
          group_name: string | null
          id: string
          importance: string | null
          incident_procedure: string | null
          inspection_cycle_note: string | null
          inspection_method: string | null
          name: string
          notes: string | null
          product_versions: string | null
          products: string[]
          remote_access: string | null
          sales_rep_id: string | null
          service_difficulty: string | null
          site_notes: string | null
          status: string
          support_count_note: string | null
          support_level: string | null
          support_method: string | null
          system_env_note: string | null
          updated_at: string
          updated_by: string | null
          visit_procedure: string | null
        }
        Insert: {
          address?: string | null
          annual_amount?: number | null
          business_scope?: string | null
          business_unit?: string | null
          contact_temperament?: string | null
          created_at?: string
          ended_on?: string | null
          ended_reason?: string | null
          extra_requirements?: string | null
          group_name?: string | null
          id?: string
          importance?: string | null
          incident_procedure?: string | null
          inspection_cycle_note?: string | null
          inspection_method?: string | null
          name: string
          notes?: string | null
          product_versions?: string | null
          products?: string[]
          remote_access?: string | null
          sales_rep_id?: string | null
          service_difficulty?: string | null
          site_notes?: string | null
          status?: string
          support_count_note?: string | null
          support_level?: string | null
          support_method?: string | null
          system_env_note?: string | null
          updated_at?: string
          updated_by?: string | null
          visit_procedure?: string | null
        }
        Update: {
          address?: string | null
          annual_amount?: number | null
          business_scope?: string | null
          business_unit?: string | null
          contact_temperament?: string | null
          created_at?: string
          ended_on?: string | null
          ended_reason?: string | null
          extra_requirements?: string | null
          group_name?: string | null
          id?: string
          importance?: string | null
          incident_procedure?: string | null
          inspection_cycle_note?: string | null
          inspection_method?: string | null
          name?: string
          notes?: string | null
          product_versions?: string | null
          products?: string[]
          remote_access?: string | null
          sales_rep_id?: string | null
          service_difficulty?: string | null
          site_notes?: string | null
          status?: string
          support_count_note?: string | null
          support_level?: string | null
          support_method?: string | null
          system_env_note?: string | null
          updated_at?: string
          updated_by?: string | null
          visit_procedure?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customers_sales_rep_id_fkey"
            columns: ["sales_rep_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      engineer_assignments: {
        Row: {
          created_at: string
          customer_id: string
          ended_on: string | null
          id: string
          note: string | null
          role: string
          staff_id: string
          started_on: string
        }
        Insert: {
          created_at?: string
          customer_id: string
          ended_on?: string | null
          id?: string
          note?: string | null
          role: string
          staff_id: string
          started_on?: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          ended_on?: string | null
          id?: string
          note?: string | null
          role?: string
          staff_id?: string
          started_on?: string
        }
        Relationships: [
          {
            foreignKeyName: "engineer_assignments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engineer_assignments_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      inspection_plans: {
        Row: {
          created_at: string
          customer_id: string
          cycle: string
          id: string
          is_active: boolean
          method: string
          months: number[]
          needs_review: boolean
          preferred_timing: string | null
          products: string[]
          source_note: string | null
          updated_at: string
          visit_months: number[]
        }
        Insert: {
          created_at?: string
          customer_id: string
          cycle: string
          id?: string
          is_active?: boolean
          method?: string
          months?: number[]
          needs_review?: boolean
          preferred_timing?: string | null
          products?: string[]
          source_note?: string | null
          updated_at?: string
          visit_months?: number[]
        }
        Update: {
          created_at?: string
          customer_id?: string
          cycle?: string
          id?: string
          is_active?: boolean
          method?: string
          months?: number[]
          needs_review?: boolean
          preferred_timing?: string | null
          products?: string[]
          source_note?: string | null
          updated_at?: string
          visit_months?: number[]
        }
        Relationships: [
          {
            foreignKeyName: "inspection_plans_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      inspection_reports: {
        Row: {
          content_type: string | null
          created_at: string
          customer_id: string
          customer_signed: boolean
          file_name: string
          file_size: number | null
          id: string
          inspection_id: string
          product: string | null
          storage_path: string
          uploaded_by: string | null
          version: number
        }
        Insert: {
          content_type?: string | null
          created_at?: string
          customer_id: string
          customer_signed?: boolean
          file_name: string
          file_size?: number | null
          id?: string
          inspection_id: string
          product?: string | null
          storage_path: string
          uploaded_by?: string | null
          version?: number
        }
        Update: {
          content_type?: string | null
          created_at?: string
          customer_id?: string
          customer_signed?: boolean
          file_name?: string
          file_size?: number | null
          id?: string
          inspection_id?: string
          product?: string | null
          storage_path?: string
          uploaded_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "inspection_reports_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspection_reports_inspection_id_fkey"
            columns: ["inspection_id"]
            isOneToOne: false
            referencedRelation: "inspections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspection_reports_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      inspections: {
        Row: {
          completed_at: string | null
          created_at: string
          customer_id: string
          engineer_id: string | null
          id: string
          method: string | null
          month: number
          plan_id: string | null
          products: string[]
          reported_at: string | null
          scheduled_date: string | null
          status: string
          summary: string | null
          updated_at: string
          updated_by: string | null
          year: number
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          customer_id: string
          engineer_id?: string | null
          id?: string
          method?: string | null
          month: number
          plan_id?: string | null
          products?: string[]
          reported_at?: string | null
          scheduled_date?: string | null
          status?: string
          summary?: string | null
          updated_at?: string
          updated_by?: string | null
          year: number
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          customer_id?: string
          engineer_id?: string | null
          id?: string
          method?: string | null
          month?: number
          plan_id?: string | null
          products?: string[]
          reported_at?: string | null
          scheduled_date?: string | null
          status?: string
          summary?: string | null
          updated_at?: string
          updated_by?: string | null
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "inspections_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspections_engineer_id_fkey"
            columns: ["engineer_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspections_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "inspection_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspections_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      issue_activities: {
        Row: {
          author_id: string | null
          body: string | null
          created_at: string
          id: string
          issue_id: string
          kind: string
        }
        Insert: {
          author_id?: string | null
          body?: string | null
          created_at?: string
          id?: string
          issue_id: string
          kind: string
        }
        Update: {
          author_id?: string | null
          body?: string | null
          created_at?: string
          id?: string
          issue_id?: string
          kind?: string
        }
        Relationships: [
          {
            foreignKeyName: "issue_activities_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "issue_activities_issue_id_fkey"
            columns: ["issue_id"]
            isOneToOne: false
            referencedRelation: "issues"
            referencedColumns: ["id"]
          },
        ]
      }
      issue_files: {
        Row: {
          content_type: string | null
          created_at: string
          file_name: string
          file_size: number | null
          id: string
          issue_id: string
          storage_path: string
          uploaded_by: string | null
        }
        Insert: {
          content_type?: string | null
          created_at?: string
          file_name: string
          file_size?: number | null
          id?: string
          issue_id: string
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          content_type?: string | null
          created_at?: string
          file_name?: string
          file_size?: number | null
          id?: string
          issue_id?: string
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "issue_files_issue_id_fkey"
            columns: ["issue_id"]
            isOneToOne: false
            referencedRelation: "issues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "issue_files_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      issues: {
        Row: {
          action: string | null
          add_to_kb: boolean
          assigned_at: string | null
          assignee_id: string | null
          cause: string | null
          channel: string | null
          created_at: string
          customer_id: string
          description: string | null
          id: string
          inspection_id: string | null
          number: number
          received_at: string
          reporter_id: string | null
          requester: string | null
          resolved_at: string | null
          severity: string
          started_at: string | null
          status: string
          system_id: string | null
          title: string
          updated_at: string
        }
        Insert: {
          action?: string | null
          add_to_kb?: boolean
          assigned_at?: string | null
          assignee_id?: string | null
          cause?: string | null
          channel?: string | null
          created_at?: string
          customer_id: string
          description?: string | null
          id?: string
          inspection_id?: string | null
          number?: never
          received_at?: string
          reporter_id?: string | null
          requester?: string | null
          resolved_at?: string | null
          severity?: string
          started_at?: string | null
          status?: string
          system_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          action?: string | null
          add_to_kb?: boolean
          assigned_at?: string | null
          assignee_id?: string | null
          cause?: string | null
          channel?: string | null
          created_at?: string
          customer_id?: string
          description?: string | null
          id?: string
          inspection_id?: string | null
          number?: never
          received_at?: string
          reporter_id?: string | null
          requester?: string | null
          resolved_at?: string | null
          severity?: string
          started_at?: string | null
          status?: string
          system_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "issues_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "issues_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "issues_inspection_id_fkey"
            columns: ["inspection_id"]
            isOneToOne: false
            referencedRelation: "inspections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "issues_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "issues_system_id_fkey"
            columns: ["system_id"]
            isOneToOne: false
            referencedRelation: "customer_systems"
            referencedColumns: ["id"]
          },
        ]
      }
      kb_articles: {
        Row: {
          author_id: string | null
          category: string
          cause: string | null
          content: string | null
          created_at: string
          customer_id: string | null
          environment: string | null
          id: string
          kind: string
          learn_order: number | null
          number: number
          product: string | null
          search_text: string
          solution: string | null
          source_issue_id: string | null
          source_note: string | null
          status: string
          symptom: string | null
          tags: string[]
          title: string
          topic: string
          updated_at: string
          updated_by: string | null
          view_count: number
        }
        Insert: {
          author_id?: string | null
          category?: string
          cause?: string | null
          content?: string | null
          created_at?: string
          customer_id?: string | null
          environment?: string | null
          id?: string
          kind?: string
          learn_order?: number | null
          number?: never
          product?: string | null
          search_text?: string
          solution?: string | null
          source_issue_id?: string | null
          source_note?: string | null
          status?: string
          symptom?: string | null
          tags?: string[]
          title: string
          topic?: string
          updated_at?: string
          updated_by?: string | null
          view_count?: number
        }
        Update: {
          author_id?: string | null
          category?: string
          cause?: string | null
          content?: string | null
          created_at?: string
          customer_id?: string | null
          environment?: string | null
          id?: string
          kind?: string
          learn_order?: number | null
          number?: never
          product?: string | null
          search_text?: string
          solution?: string | null
          source_issue_id?: string | null
          source_note?: string | null
          status?: string
          symptom?: string | null
          tags?: string[]
          title?: string
          topic?: string
          updated_at?: string
          updated_by?: string | null
          view_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "kb_articles_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kb_articles_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kb_articles_source_issue_id_fkey"
            columns: ["source_issue_id"]
            isOneToOne: true
            referencedRelation: "issues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kb_articles_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      kb_helpful: {
        Row: {
          article_id: string
          created_at: string
          user_id: string
        }
        Insert: {
          article_id: string
          created_at?: string
          user_id: string
        }
        Update: {
          article_id?: string
          created_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "kb_helpful_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "kb_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kb_helpful_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_deliveries: {
        Row: {
          channel: string
          created_at: string
          dedupe_key: string | null
          error: string | null
          id: number
          recipient: string | null
          status: string
          title: string
          type: string
        }
        Insert: {
          channel: string
          created_at?: string
          dedupe_key?: string | null
          error?: string | null
          id?: never
          recipient?: string | null
          status: string
          title: string
          type: string
        }
        Update: {
          channel?: string
          created_at?: string
          dedupe_key?: string | null
          error?: string | null
          id?: never
          recipient?: string | null
          status?: string
          title?: string
          type?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          dedupe_key: string | null
          id: string
          link: string | null
          read_at: string | null
          title: string
          type: string
          user_id: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          dedupe_key?: string | null
          id?: string
          link?: string | null
          read_at?: string | null
          title: string
          type: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          dedupe_key?: string | null
          id?: string
          link?: string | null
          read_at?: string | null
          title?: string
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          email: string
          id: string
          is_active: boolean
          must_change_password: boolean
          name: string
          notify_email: boolean
          notify_kakaowork: boolean
          phone: string | null
          role: Database["public"]["Enums"]["user_role"]
          team: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          email: string
          id: string
          is_active?: boolean
          must_change_password?: boolean
          name: string
          notify_email?: boolean
          notify_kakaowork?: boolean
          phone?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          team?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          is_active?: boolean
          must_change_password?: boolean
          name?: string
          notify_email?: boolean
          notify_kakaowork?: boolean
          phone?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          team?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      release_note_items: {
        Row: {
          category: string
          category_raw: string | null
          children: Json
          id: number
          issue_ids: string[]
          release_id: string
          search_text: string
          section_notices: string[]
          seq: number
          sub_text: string
          tags: string[]
          text: string
          vuln_ids: string[]
        }
        Insert: {
          category: string
          category_raw?: string | null
          children?: Json
          id?: never
          issue_ids?: string[]
          release_id: string
          search_text?: string
          section_notices?: string[]
          seq: number
          sub_text?: string
          tags?: string[]
          text: string
          vuln_ids?: string[]
        }
        Update: {
          category?: string
          category_raw?: string | null
          children?: Json
          id?: never
          issue_ids?: string[]
          release_id?: string
          search_text?: string
          section_notices?: string[]
          seq?: number
          sub_text?: string
          tags?: string[]
          text?: string
          vuln_ids?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "release_note_items_release_id_fkey"
            columns: ["release_id"]
            isOneToOne: false
            referencedRelation: "release_notes"
            referencedColumns: ["id"]
          },
        ]
      }
      release_notes: {
        Row: {
          id: string
          item_count: number
          loaded_at: string
          notices: string[]
          product: string
          product_label: string
          raw: Json
          release_date: string | null
          source_page_title: string | null
          source_url: string | null
          tags: string[]
          vendor: string
          version: string
          version_line: string
          version_sort: number[]
          vuln_ids: string[]
        }
        Insert: {
          id?: string
          item_count?: number
          loaded_at?: string
          notices?: string[]
          product: string
          product_label: string
          raw: Json
          release_date?: string | null
          source_page_title?: string | null
          source_url?: string | null
          tags?: string[]
          vendor: string
          version: string
          version_line: string
          version_sort: number[]
          vuln_ids?: string[]
        }
        Update: {
          id?: string
          item_count?: number
          loaded_at?: string
          notices?: string[]
          product?: string
          product_label?: string
          raw?: Json
          release_date?: string | null
          source_page_title?: string | null
          source_url?: string | null
          tags?: string[]
          vendor?: string
          version?: string
          version_line?: string
          version_sort?: number[]
          vuln_ids?: string[]
        }
        Relationships: []
      }
      report_templates: {
        Row: {
          created_at: string
          customer_id: string | null
          file_name: string
          id: string
          is_active: boolean
          name: string
          product: string | null
          storage_path: string
          uploaded_by: string | null
          version: number
        }
        Insert: {
          created_at?: string
          customer_id?: string | null
          file_name: string
          id?: string
          is_active?: boolean
          name: string
          product?: string | null
          storage_path: string
          uploaded_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          customer_id?: string | null
          file_name?: string
          id?: string
          is_active?: boolean
          name?: string
          product?: string | null
          storage_path?: string
          uploaded_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "report_templates_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_templates_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      secret_access_logs: {
        Row: {
          accessed_at: string
          customer_id: string
          id: number
          target_id: string
          target_type: string
          user_id: string
        }
        Insert: {
          accessed_at?: string
          customer_id: string
          id?: never
          target_id: string
          target_type: string
          user_id: string
        }
        Update: {
          accessed_at?: string
          customer_id?: string
          id?: never
          target_id?: string
          target_type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "secret_access_logs_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "secret_access_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      security_bulletins: {
        Row: {
          affected: NonNullable<Json>
          analyst_note: string | null
          title_ko: string | null
          apars: string[]
          collected_at: string
          cve_ids: string[]
          cves: NonNullable<Json>
          doc_no: string
          features: string[]
          id: string
          kind: string
          max_cvss: number | null
          modified_on: string | null
          products: string[]
          published_on: string | null
          raw_text: string | null
          remediation: string | null
          source: string
          summary: string | null
          target_fixes: string[]
          title: string
          updated_at: string
          url: string
          vendor: string
          workarounds: string | null
        }
        Insert: {
          affected?: NonNullable<Json>
          analyst_note?: string | null
          title_ko?: string | null
          apars?: string[]
          collected_at?: string
          cve_ids?: string[]
          cves?: NonNullable<Json>
          doc_no: string
          features?: string[]
          id?: string
          kind?: string
          max_cvss?: number | null
          modified_on?: string | null
          products?: string[]
          published_on?: string | null
          raw_text?: string | null
          remediation?: string | null
          source?: string
          summary?: string | null
          target_fixes?: string[]
          title: string
          updated_at?: string
          url: string
          vendor?: string
          workarounds?: string | null
        }
        Update: {
          affected?: NonNullable<Json>
          analyst_note?: string | null
          title_ko?: string | null
          apars?: string[]
          collected_at?: string
          cve_ids?: string[]
          cves?: NonNullable<Json>
          doc_no?: string
          features?: string[]
          id?: string
          kind?: string
          max_cvss?: number | null
          modified_on?: string | null
          products?: string[]
          published_on?: string | null
          raw_text?: string | null
          remediation?: string | null
          source?: string
          summary?: string | null
          target_fixes?: string[]
          title?: string
          updated_at?: string
          url?: string
          vendor?: string
          workarounds?: string | null
        }
        Relationships: []
      }
      security_collect_runs: {
        Row: {
          id: string
          new_count: number
          ok: boolean
          ran_at: string
          source: string
          summary: string
        }
        Insert: {
          id?: string
          new_count?: number
          ok: boolean
          ran_at?: string
          source: string
          summary: string
        }
        Update: {
          id?: string
          new_count?: number
          ok?: boolean
          ran_at?: string
          source?: string
          summary?: string
        }
        Relationships: []
      }
      security_mail_items: {
        Row: {
          apar: string | null
          brief: Json | null
          category: string
          created_at: string
          doc_no: string | null
          id: string
          kind: string
          node: string | null
          received_at: string
          title: string
          title_ko: string | null
          url: string
        }
        Insert: {
          apar?: string | null
          brief?: Json | null
          category?: string
          created_at?: string
          doc_no?: string | null
          id?: string
          kind: string
          node?: string | null
          received_at: string
          title: string
          title_ko?: string | null
          url: string
        }
        Update: {
          apar?: string | null
          brief?: Json | null
          category?: string
          created_at?: string
          doc_no?: string | null
          id?: string
          kind?: string
          node?: string | null
          received_at?: string
          title?: string
          title_ko?: string | null
          url?: string
        }
        Relationships: []
      }
      security_servers: {
        Row: {
          check_method: string | null
          customer_id: string
          edition: string | null
          features: string[] | null
          features_checked_on: string | null
          id: string
          note: string | null
          product: string
          server_name: string
          updated_at: string
          updated_by: string | null
          version: string | null
        }
        Insert: {
          check_method?: string | null
          customer_id: string
          edition?: string | null
          features?: string[] | null
          features_checked_on?: string | null
          id?: string
          note?: string | null
          product: string
          server_name: string
          updated_at?: string
          updated_by?: string | null
          version?: string | null
        }
        Update: {
          check_method?: string | null
          customer_id?: string
          edition?: string | null
          features?: string[] | null
          features_checked_on?: string | null
          id?: string
          note?: string | null
          product?: string
          server_name?: string
          updated_at?: string
          updated_by?: string | null
          version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "security_servers_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "security_servers_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      security_verdicts: {
        Row: {
          action_status: string | null
          bulletin_id: string
          customer_id: string
          how_to_check: string | null
          id: string
          reason: string | null
          server_id: string | null
          source: string
          status: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          action_status?: string | null
          bulletin_id: string
          customer_id: string
          how_to_check?: string | null
          id?: string
          reason?: string | null
          server_id?: string | null
          source?: string
          status: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          action_status?: string | null
          bulletin_id?: string
          customer_id?: string
          how_to_check?: string | null
          id?: string
          reason?: string | null
          server_id?: string | null
          source?: string
          status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "security_verdicts_bulletin_id_fkey"
            columns: ["bulletin_id"]
            isOneToOne: false
            referencedRelation: "security_bulletins"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "security_verdicts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "security_verdicts_server_id_fkey"
            columns: ["server_id"]
            isOneToOne: false
            referencedRelation: "security_servers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "security_verdicts_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      staff: {
        Row: {
          created_at: string
          department: string | null
          email: string | null
          id: string
          is_active: boolean
          kind: Database["public"]["Enums"]["staff_kind"]
          name: string
          profile_id: string | null
        }
        Insert: {
          created_at?: string
          department?: string | null
          email?: string | null
          id?: string
          is_active?: boolean
          kind: Database["public"]["Enums"]["staff_kind"]
          name: string
          profile_id?: string | null
        }
        Update: {
          created_at?: string
          department?: string | null
          email?: string | null
          id?: string
          is_active?: boolean
          kind?: Database["public"]["Enums"]["staff_kind"]
          name?: string
          profile_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "staff_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      work_schedule_engineers: {
        Row: {
          schedule_id: string
          staff_id: string
        }
        Insert: {
          schedule_id: string
          staff_id: string
        }
        Update: {
          schedule_id?: string
          staff_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_schedule_engineers_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "work_schedules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_schedule_engineers_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      work_schedules: {
        Row: {
          created_at: string
          created_by: string | null
          customer_id: string | null
          day_part: string
          end_date: string
          id: string
          inspection_id: string | null
          issue_id: string | null
          kind: string
          method: string
          note: string | null
          start_date: string
          status: string
          title: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          day_part?: string
          end_date: string
          id?: string
          inspection_id?: string | null
          issue_id?: string | null
          kind: string
          method?: string
          note?: string | null
          start_date: string
          status?: string
          title?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          day_part?: string
          end_date?: string
          id?: string
          inspection_id?: string | null
          issue_id?: string | null
          kind?: string
          method?: string
          note?: string | null
          start_date?: string
          status?: string
          title?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "work_schedules_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_schedules_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_schedules_inspection_id_fkey"
            columns: ["inspection_id"]
            isOneToOne: false
            referencedRelation: "inspections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_schedules_issue_id_fkey"
            columns: ["issue_id"]
            isOneToOne: false
            referencedRelation: "issues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_schedules_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      backfill_work_schedules: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      is_schedule_engineer: {
        Args: { p_schedule_id: string }
        Returns: boolean
      }
      sync_inspection_date_for: {
        Args: { p_inspection_id: string }
        Returns: undefined
      }
      current_user_role: {
        Args: never
        Returns: Database["public"]["Enums"]["user_role"]
      }
      is_admin: { Args: never; Returns: boolean }
      is_assigned_engineer: {
        Args: { p_customer_id: string }
        Returns: boolean
      }
      is_my_sales_customer: {
        Args: { p_customer_id: string }
        Returns: boolean
      }
      customer_delete_blockers: {
        Args: { p_id: string }
        Returns: {
          done_inspections: number
          issues: number
          report_files: number
        }[]
      }
      end_customer_contract: {
        Args: { p_ended_on: string; p_id: string; p_reason?: string }
        Returns: number
      }
      resume_customer_contract: { Args: { p_id: string }; Returns: undefined }
      is_staff_user: { Args: never; Returns: boolean }
      kb_facets: {
        Args: never
        Returns: {
          category: string
          kind: string
          n: number
          status: string
          topic: string
        }[]
      }
      kb_record_view: { Args: { p_id: string }; Returns: undefined }
      load_asana_tasks: {
        Args: { p_tasks: Json }
        Returns: {
          inserted: number
          updated: number
        }[]
      }
      load_release_notes: {
        Args: { p_releases: Json; p_vendor: string }
        Returns: {
          inserted: number
          items: number
          updated: number
        }[]
      }
      load_security_bulletin: {
        Args: { p: Json }
        Returns: {
          id: string
          inserted: boolean
        }[]
      }
      release_note_flatten: { Args: { p_children: Json }; Returns: string }
      search_kb: {
        Args: { lim?: number; published_only?: boolean; q: string }
        Returns: {
          hits: number
          id: string
          similarity: number
        }[]
      }
      sync_security_verdicts: {
        Args: { p_bulletin_ids: string[]; p_customer_id?: string; p_rows: Json }
        Returns: {
          deleted: number
          inserted: number
          kept_manual: number
          updated: number
        }[]
      }
    }
    Enums: {
      staff_kind: "engineer" | "sales"
      user_role: "admin" | "engineer" | "sales"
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
      staff_kind: ["engineer", "sales"],
      user_role: ["admin", "engineer", "sales"],
    },
  },
} as const
