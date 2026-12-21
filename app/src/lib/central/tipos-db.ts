// GENERADO por central/scripts/tipos.sh (supabase gen types --lang typescript, local). No editar a mano.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "actividad": {
                  Row: {
                    "clave_nombre": string | null,"cliente_id": string | null,"creado_en": string,"detalle": Json | null,"donde": string,"eliminado_en": string | null,"id": string,"persona_id": string | null,"quien": string,"resultado": string,"rol": string | null,"tipo": string
                  }
                  ComputedFields: never
                  Insert: {
                    "clave_nombre"?: string | null,"cliente_id"?: string | null,"creado_en"?: string,"detalle"?: Json | null,"donde": string,"eliminado_en"?: string | null,"id"?: string,"persona_id"?: string | null,"quien": string,"resultado": string,"rol"?: string | null,"tipo": string
                  }
                  Update: {
                    "clave_nombre"?: string | null,"cliente_id"?: string | null,"creado_en"?: string,"detalle"?: Json | null,"donde"?: string,"eliminado_en"?: string | null,"id"?: string,"persona_id"?: string | null,"quien"?: string,"resultado"?: string,"rol"?: string | null,"tipo"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "actividad_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "cliente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "actividad_persona_id_fkey"
      columns: ["persona_id"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"ajuste_global": {
                  Row: {
                    "creado_en": string,"eliminado_en": string | null,"id": string,"meta_clips_dia": number,"meta_trials_dia": number,"tarifa_por_mil": number,"trials_cuentan_pago": boolean,"ubicacion_global": Json | null,"ubicacion_modo": string,"umbral_pegando": number
                  }
                  ComputedFields: never
                  Insert: {
                    "creado_en"?: string,"eliminado_en"?: string | null,"id"?: string,"meta_clips_dia"?: number,"meta_trials_dia"?: number,"tarifa_por_mil"?: number,"trials_cuentan_pago"?: boolean,"ubicacion_global"?: Json | null,"ubicacion_modo"?: string,"umbral_pegando"?: number
                  }
                  Update: {
                    "creado_en"?: string,"eliminado_en"?: string | null,"id"?: string,"meta_clips_dia"?: number,"meta_trials_dia"?: number,"tarifa_por_mil"?: number,"trials_cuentan_pago"?: boolean,"ubicacion_global"?: Json | null,"ubicacion_modo"?: string,"umbral_pegando"?: number
                  }
                  Relationships: [
                    
                  ]
                },"bruto_enlace": {
                  Row: {
                    "cliente_id": string,"creado_en": string,"eliminado_en": string | null,"id": string,"persona_id": string,"titulo": string | null,"url": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cliente_id": string,"creado_en"?: string,"eliminado_en"?: string | null,"id"?: string,"persona_id": string,"titulo"?: string | null,"url": string
                  }
                  Update: {
                    "cliente_id"?: string,"creado_en"?: string,"eliminado_en"?: string | null,"id"?: string,"persona_id"?: string,"titulo"?: string | null,"url"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bruto_enlace_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "cliente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bruto_enlace_persona_id_fkey"
      columns: ["persona_id"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"clave_mcp": {
                  Row: {
                    "caduca_en": string | null,"creada_por": string | null,"creado_en": string,"eliminado_en": string | null,"final": string,"hash": string,"id": string,"nombre": string,"permisos": (string)[],"persona_id": string,"revocada_en": string | null,"ultimo_uso": string | null,"ventana_inicio": string | null,"ventana_usos": number
                  }
                  ComputedFields: never
                  Insert: {
                    "caduca_en"?: string | null,"creada_por"?: string | null,"creado_en"?: string,"eliminado_en"?: string | null,"final": string,"hash": string,"id"?: string,"nombre": string,"permisos": (string)[],"persona_id": string,"revocada_en"?: string | null,"ultimo_uso"?: string | null,"ventana_inicio"?: string | null,"ventana_usos"?: number
                  }
                  Update: {
                    "caduca_en"?: string | null,"creada_por"?: string | null,"creado_en"?: string,"eliminado_en"?: string | null,"final"?: string,"hash"?: string,"id"?: string,"nombre"?: string,"permisos"?: (string)[],"persona_id"?: string,"revocada_en"?: string | null,"ultimo_uso"?: string | null,"ventana_inicio"?: string | null,"ventana_usos"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "clave_mcp_creada_por_fkey"
      columns: ["creada_por"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "clave_mcp_persona_id_fkey"
      columns: ["persona_id"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"cliente": {
                  Row: {
                    "creado_en": string,"datos_marca": NonNullable<Json>,"eliminado_en": string | null,"id": string,"logo_url": string | null,"nombre": string
                  }
                  ComputedFields: never
                  Insert: {
                    "creado_en"?: string,"datos_marca"?: NonNullable<Json>,"eliminado_en"?: string | null,"id"?: string,"logo_url"?: string | null,"nombre": string
                  }
                  Update: {
                    "creado_en"?: string,"datos_marca"?: NonNullable<Json>,"eliminado_en"?: string | null,"id"?: string,"logo_url"?: string | null,"nombre"?: string
                  }
                  Relationships: [
                    
                  ]
                },"conexion_zernio": {
                  Row: {
                    "actualizado_en": string,"creado_en": string,"eliminado_en": string | null,"id": string,"persona_id": string,"secreto_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actualizado_en"?: string,"creado_en"?: string,"eliminado_en"?: string | null,"id"?: string,"persona_id": string,"secreto_id": string
                  }
                  Update: {
                    "actualizado_en"?: string,"creado_en"?: string,"eliminado_en"?: string | null,"id"?: string,"persona_id"?: string,"secreto_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "conexion_zernio_persona_id_fkey"
      columns: ["persona_id"]
isOneToOne: true
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"cuenta_social": {
                  Row: {
                    "cliente_id": string,"clipper_id": string | null,"compartida": boolean,"creado_en": string,"eliminado_en": string | null,"estado": string,"id": string,"meta_reels_dia": number | null,"meta_trials_dia": number | null,"red": string,"ubicacion": Json | null,"usuario": string,"zernio_cuenta_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cliente_id": string,"clipper_id"?: string | null,"compartida"?: boolean,"creado_en"?: string,"eliminado_en"?: string | null,"estado"?: string,"id"?: string,"meta_reels_dia"?: number | null,"meta_trials_dia"?: number | null,"red": string,"ubicacion"?: Json | null,"usuario": string,"zernio_cuenta_id"?: string | null
                  }
                  Update: {
                    "cliente_id"?: string,"clipper_id"?: string | null,"compartida"?: boolean,"creado_en"?: string,"eliminado_en"?: string | null,"estado"?: string,"id"?: string,"meta_reels_dia"?: number | null,"meta_trials_dia"?: number | null,"red"?: string,"ubicacion"?: Json | null,"usuario"?: string,"zernio_cuenta_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "cuenta_social_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "cliente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cuenta_social_clipper_id_fkey"
      columns: ["clipper_id"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"encargo": {
                  Row: {
                    "actualizado_en": string,"cliente_id": string,"creado_en": string,"datos": NonNullable<Json>,"ejecuta": string,"eliminado_en": string | null,"estado": string,"id": string,"pedido_por": string,"resultado": Json | null,"tipo": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actualizado_en"?: string,"cliente_id": string,"creado_en"?: string,"datos"?: NonNullable<Json>,"ejecuta": string,"eliminado_en"?: string | null,"estado"?: string,"id"?: string,"pedido_por": string,"resultado"?: Json | null,"tipo": string
                  }
                  Update: {
                    "actualizado_en"?: string,"cliente_id"?: string,"creado_en"?: string,"datos"?: NonNullable<Json>,"ejecuta"?: string,"eliminado_en"?: string | null,"estado"?: string,"id"?: string,"pedido_por"?: string,"resultado"?: Json | null,"tipo"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "encargo_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "cliente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "encargo_ejecuta_fkey"
      columns: ["ejecuta"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "encargo_pedido_por_fkey"
      columns: ["pedido_por"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"encargo_usado": {
                  Row: {
                    "encargo_id": string,"publicacion_id": string,"usado_en": string
                  }
                  ComputedFields: never
                  Insert: {
                    "encargo_id": string,"publicacion_id": string,"usado_en"?: string
                  }
                  Update: {
                    "encargo_id"?: string,"publicacion_id"?: string,"usado_en"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "encargo_usado_encargo_id_fkey"
      columns: ["encargo_id"]
isOneToOne: true
      referencedRelation: "encargo"
      referencedColumns: ["id"]
    }
                  ]
                },"enlace_acceso": {
                  Row: {
                    "cliente_id": string,"codigo": string,"creado_en": string,"creado_por": string | null,"eliminado_en": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cliente_id": string,"codigo"?: string,"creado_en"?: string,"creado_por"?: string | null,"eliminado_en"?: string | null
                  }
                  Update: {
                    "cliente_id"?: string,"codigo"?: string,"creado_en"?: string,"creado_por"?: string | null,"eliminado_en"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "enlace_acceso_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "cliente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "enlace_acceso_creado_por_fkey"
      columns: ["creado_por"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"enlace_invitacion": {
                  Row: {
                    "cliente_id": string,"creado_en": string,"email": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cliente_id": string,"creado_en"?: string,"email": string
                  }
                  Update: {
                    "cliente_id"?: string,"creado_en"?: string,"email"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "enlace_invitacion_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "cliente"
      referencedColumns: ["id"]
    }
                  ]
                },"envio_revision": {
                  Row: {
                    "cliente_id": string,"clipper_id": string,"comentario": string | null,"creado_en": string,"cuenta_social_id": string,"eliminado_en": string | null,"enlace_drive": string,"enlaces_version": NonNullable<Json>,"estado": string,"huellas_version": NonNullable<Json>,"id": string,"revisado_en": string | null,"revisado_por": string | null,"tipo": string,"version_ids": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "cliente_id": string,"clipper_id": string,"comentario"?: string | null,"creado_en"?: string,"cuenta_social_id": string,"eliminado_en"?: string | null,"enlace_drive": string,"enlaces_version"?: NonNullable<Json>,"estado"?: string,"huellas_version"?: NonNullable<Json>,"id"?: string,"revisado_en"?: string | null,"revisado_por"?: string | null,"tipo"?: string,"version_ids": (string)[]
                  }
                  Update: {
                    "cliente_id"?: string,"clipper_id"?: string,"comentario"?: string | null,"creado_en"?: string,"cuenta_social_id"?: string,"eliminado_en"?: string | null,"enlace_drive"?: string,"enlaces_version"?: NonNullable<Json>,"estado"?: string,"huellas_version"?: NonNullable<Json>,"id"?: string,"revisado_en"?: string | null,"revisado_por"?: string | null,"tipo"?: string,"version_ids"?: (string)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "envio_revision_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "cliente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "envio_revision_clipper_id_fkey"
      columns: ["clipper_id"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "envio_revision_cuenta_social_id_fkey"
      columns: ["cuenta_social_id"]
isOneToOne: false
      referencedRelation: "cuenta_social"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "envio_revision_revisado_por_fkey"
      columns: ["revisado_por"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"error_app": {
                  Row: {
                    "arreglado_en": string | null,"clave_nombre": string | null,"cliente_id": string | null,"codigo": string | null,"creado_en": string,"eliminado_en": string | null,"id": string,"persona_id": string | null,"quien": string,"rol": string | null,"sitio": string,"texto": string
                  }
                  ComputedFields: never
                  Insert: {
                    "arreglado_en"?: string | null,"clave_nombre"?: string | null,"cliente_id"?: string | null,"codigo"?: string | null,"creado_en"?: string,"eliminado_en"?: string | null,"id"?: string,"persona_id"?: string | null,"quien": string,"rol"?: string | null,"sitio": string,"texto": string
                  }
                  Update: {
                    "arreglado_en"?: string | null,"clave_nombre"?: string | null,"cliente_id"?: string | null,"codigo"?: string | null,"creado_en"?: string,"eliminado_en"?: string | null,"id"?: string,"persona_id"?: string | null,"quien"?: string,"rol"?: string | null,"sitio"?: string,"texto"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "error_app_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "cliente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "error_app_persona_id_fkey"
      columns: ["persona_id"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"estilo_publicado": {
                  Row: {
                    "actualizado_en": string,"ambito": string,"carpeta": string,"cliente_id": string | null,"creado_en": string,"eliminado_en": string | null,"id": string,"nombre": string,"publicado_por": string,"ruta_storage": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "actualizado_en"?: string,"ambito": string,"carpeta": string,"cliente_id"?: string | null,"creado_en"?: string,"eliminado_en"?: string | null,"id"?: string,"nombre": string,"publicado_por": string,"ruta_storage": string,"version"?: number
                  }
                  Update: {
                    "actualizado_en"?: string,"ambito"?: string,"carpeta"?: string,"cliente_id"?: string | null,"creado_en"?: string,"eliminado_en"?: string | null,"id"?: string,"nombre"?: string,"publicado_por"?: string,"ruta_storage"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "estilo_publicado_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "cliente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estilo_publicado_publicado_por_fkey"
      columns: ["publicado_por"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"evento_clip": {
                  Row: {
                    "cliente_id": string,"clip_id": string,"creado_en": string,"eliminado_en": string | null,"id": string,"ocurrido_en": string,"persona_id": string,"tipo": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cliente_id": string,"clip_id": string,"creado_en"?: string,"eliminado_en"?: string | null,"id": string,"ocurrido_en"?: string,"persona_id": string,"tipo": string
                  }
                  Update: {
                    "cliente_id"?: string,"clip_id"?: string,"creado_en"?: string,"eliminado_en"?: string | null,"id"?: string,"ocurrido_en"?: string,"persona_id"?: string,"tipo"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "evento_clip_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "cliente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "evento_clip_persona_id_fkey"
      columns: ["persona_id"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"ganador": {
                  Row: {
                    "cliente_id": string,"creado_en": string,"eliminado_en": string | null,"huella_dhash": string,"id": string,"marcado_en": string,"persona_id": string,"publicacion_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cliente_id": string,"creado_en"?: string,"eliminado_en"?: string | null,"huella_dhash": string,"id"?: string,"marcado_en"?: string,"persona_id": string,"publicacion_id": string
                  }
                  Update: {
                    "cliente_id"?: string,"creado_en"?: string,"eliminado_en"?: string | null,"huella_dhash"?: string,"id"?: string,"marcado_en"?: string,"persona_id"?: string,"publicacion_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ganador_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "cliente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ganador_persona_id_fkey"
      columns: ["persona_id"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ganador_publicacion_id_fkey"
      columns: ["publicacion_id"]
isOneToOne: false
      referencedRelation: "publicacion"
      referencedColumns: ["id"]
    }
                  ]
                },"leccion": {
                  Row: {
                    "cliente_id": string | null,"creado_en": string,"creado_por": string | null,"duracion": string,"eliminado_en": string | null,"id": string,"mapa": NonNullable<Json>,"orden": number,"pasos": NonNullable<Json>,"resumen": string,"titulo": string,"video_url": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cliente_id"?: string | null,"creado_en"?: string,"creado_por"?: string | null,"duracion"?: string,"eliminado_en"?: string | null,"id"?: string,"mapa"?: NonNullable<Json>,"orden"?: number,"pasos"?: NonNullable<Json>,"resumen"?: string,"titulo": string,"video_url"?: string | null
                  }
                  Update: {
                    "cliente_id"?: string | null,"creado_en"?: string,"creado_por"?: string | null,"duracion"?: string,"eliminado_en"?: string | null,"id"?: string,"mapa"?: NonNullable<Json>,"orden"?: number,"pasos"?: NonNullable<Json>,"resumen"?: string,"titulo"?: string,"video_url"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "leccion_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "cliente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leccion_creado_por_fkey"
      columns: ["creado_por"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"leccion_vista": {
                  Row: {
                    "creado_en": string,"eliminado_en": string | null,"id": string,"leccion_id": string,"persona_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "creado_en"?: string,"eliminado_en"?: string | null,"id": string,"leccion_id": string,"persona_id"?: string
                  }
                  Update: {
                    "creado_en"?: string,"eliminado_en"?: string | null,"id"?: string,"leccion_id"?: string,"persona_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "leccion_vista_leccion_id_fkey"
      columns: ["leccion_id"]
isOneToOne: false
      referencedRelation: "leccion"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leccion_vista_persona_id_fkey"
      columns: ["persona_id"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"membresia": {
                  Row: {
                    "cliente_id": string,"creado_en": string,"eliminado_en": string | null,"en_prueba": boolean,"id": string,"persona_id": string,"responsable_id": string | null,"rol": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cliente_id": string,"creado_en"?: string,"eliminado_en"?: string | null,"en_prueba"?: boolean,"id"?: string,"persona_id": string,"responsable_id"?: string | null,"rol": string
                  }
                  Update: {
                    "cliente_id"?: string,"creado_en"?: string,"eliminado_en"?: string | null,"en_prueba"?: boolean,"id"?: string,"persona_id"?: string,"responsable_id"?: string | null,"rol"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "membresia_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "cliente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "membresia_persona_id_fkey"
      columns: ["persona_id"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "membresia_responsable_id_fkey"
      columns: ["responsable_id"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"mes_cerrado": {
                  Row: {
                    "cerrado_en": string,"cliente_id": string,"mes": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cerrado_en"?: string,"cliente_id": string,"mes": string
                  }
                  Update: {
                    "cerrado_en"?: string,"cliente_id"?: string,"mes"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mes_cerrado_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "cliente"
      referencedColumns: ["id"]
    }
                  ]
                },"meta_persona": {
                  Row: {
                    "actualizado_en": string,"actualizado_por": string | null,"meta_clips_dia": number | null,"meta_trials_dia": number | null,"persona_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actualizado_en"?: string,"actualizado_por"?: string | null,"meta_clips_dia"?: number | null,"meta_trials_dia"?: number | null,"persona_id": string
                  }
                  Update: {
                    "actualizado_en"?: string,"actualizado_por"?: string | null,"meta_clips_dia"?: number | null,"meta_trials_dia"?: number | null,"persona_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "meta_persona_actualizado_por_fkey"
      columns: ["actualizado_por"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "meta_persona_persona_id_fkey"
      columns: ["persona_id"]
isOneToOne: true
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"metrica": {
                  Row: {
                    "comentarios": number,"compartidos": number,"creado_en": string,"eliminado_en": string | null,"guardados": number | null,"id": string,"leida_en": string,"likes": number,"mes_pago": string,"publicacion_id": string,"retencion": number | null,"vistas": number
                  }
                  ComputedFields: never
                  Insert: {
                    "comentarios"?: number,"compartidos"?: number,"creado_en"?: string,"eliminado_en"?: string | null,"guardados"?: number | null,"id": string,"leida_en": string,"likes"?: number,"mes_pago": string,"publicacion_id": string,"retencion"?: number | null,"vistas"?: number
                  }
                  Update: {
                    "comentarios"?: number,"compartidos"?: number,"creado_en"?: string,"eliminado_en"?: string | null,"guardados"?: number | null,"id"?: string,"leida_en"?: string,"likes"?: number,"mes_pago"?: string,"publicacion_id"?: string,"retencion"?: number | null,"vistas"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "metrica_publicacion_id_fkey"
      columns: ["publicacion_id"]
isOneToOne: false
      referencedRelation: "publicacion"
      referencedColumns: ["id"]
    }
                  ]
                },"onboarding_progreso": {
                  Row: {
                    "actualizado_en": string,"creado_en": string,"eliminado_en": string | null,"hechos": NonNullable<Json>,"id": string,"persona_id": string,"plataforma": string,"pospuesto": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "actualizado_en"?: string,"creado_en"?: string,"eliminado_en"?: string | null,"hechos"?: NonNullable<Json>,"id": string,"persona_id"?: string,"plataforma"?: string,"pospuesto"?: boolean
                  }
                  Update: {
                    "actualizado_en"?: string,"creado_en"?: string,"eliminado_en"?: string | null,"hechos"?: NonNullable<Json>,"id"?: string,"persona_id"?: string,"plataforma"?: string,"pospuesto"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "onboarding_progreso_persona_id_fkey"
      columns: ["persona_id"]
isOneToOne: true
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"pago_mes": {
                  Row: {
                    "cerrado_en": string | null,"cliente_id": string,"clipper_id": string,"creado_en": string,"eliminado_en": string | null,"estado": string,"id": string,"importe": number,"mes": string,"pagado_en": string | null,"publicaciones": number,"tarifa_por_mil": number,"vistas": number
                  }
                  ComputedFields: never
                  Insert: {
                    "cerrado_en"?: string | null,"cliente_id": string,"clipper_id": string,"creado_en"?: string,"eliminado_en"?: string | null,"estado"?: string,"id"?: string,"importe"?: number,"mes": string,"pagado_en"?: string | null,"publicaciones"?: number,"tarifa_por_mil": number,"vistas"?: number
                  }
                  Update: {
                    "cerrado_en"?: string | null,"cliente_id"?: string,"clipper_id"?: string,"creado_en"?: string,"eliminado_en"?: string | null,"estado"?: string,"id"?: string,"importe"?: number,"mes"?: string,"pagado_en"?: string | null,"publicaciones"?: number,"tarifa_por_mil"?: number,"vistas"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "pago_mes_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "cliente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pago_mes_clipper_id_fkey"
      columns: ["clipper_id"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"persona": {
                  Row: {
                    "carpeta_drive": string | null,"creado_en": string,"eliminado_en": string | null,"email": string,"es_superadmin": boolean,"estado": string,"id": string,"nombre": string
                  }
                  ComputedFields: never
                  Insert: {
                    "carpeta_drive"?: string | null,"creado_en"?: string,"eliminado_en"?: string | null,"email": string,"es_superadmin"?: boolean,"estado"?: string,"id": string,"nombre": string
                  }
                  Update: {
                    "carpeta_drive"?: string | null,"creado_en"?: string,"eliminado_en"?: string | null,"email"?: string,"es_superadmin"?: boolean,"estado"?: string,"id"?: string,"nombre"?: string
                  }
                  Relationships: [
                    
                  ]
                },"publicacion": {
                  Row: {
                    "al_feed_en": string | null,"al_feed_por": string | null,"cliente_id": string,"creado_en": string,"cuenta_social_id": string,"eliminado_en": string | null,"estado": string,"gancho": string | null,"gancho_origen": string | null,"gancho_tipo": string | null,"huella_dhash": string,"id": string,"persona_id": string,"por_clipper": boolean,"publicada_en": string | null,"tipo": string,"version_id": string,"zernio_post_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "al_feed_en"?: string | null,"al_feed_por"?: string | null,"cliente_id": string,"creado_en"?: string,"cuenta_social_id": string,"eliminado_en"?: string | null,"estado": string,"gancho"?: string | null,"gancho_origen"?: string | null,"gancho_tipo"?: string | null,"huella_dhash": string,"id": string,"persona_id": string,"por_clipper"?: boolean,"publicada_en"?: string | null,"tipo": string,"version_id": string,"zernio_post_id"?: string | null
                  }
                  Update: {
                    "al_feed_en"?: string | null,"al_feed_por"?: string | null,"cliente_id"?: string,"creado_en"?: string,"cuenta_social_id"?: string,"eliminado_en"?: string | null,"estado"?: string,"gancho"?: string | null,"gancho_origen"?: string | null,"gancho_tipo"?: string | null,"huella_dhash"?: string,"id"?: string,"persona_id"?: string,"por_clipper"?: boolean,"publicada_en"?: string | null,"tipo"?: string,"version_id"?: string,"zernio_post_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "publicacion_al_feed_por_fkey"
      columns: ["al_feed_por"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "publicacion_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "cliente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "publicacion_cuenta_social_id_fkey"
      columns: ["cuenta_social_id"]
isOneToOne: false
      referencedRelation: "cuenta_social"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "publicacion_persona_id_fkey"
      columns: ["persona_id"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"solicitud_acceso": {
                  Row: {
                    "cliente_id": string | null,"creado_en": string,"eliminado_en": string | null,"email": string,"estado": string,"id": string,"nombre": string,"responsable_id": string | null,"rol": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cliente_id"?: string | null,"creado_en"?: string,"eliminado_en"?: string | null,"email": string,"estado"?: string,"id"?: string,"nombre": string,"responsable_id"?: string | null,"rol"?: string | null
                  }
                  Update: {
                    "cliente_id"?: string | null,"creado_en"?: string,"eliminado_en"?: string | null,"email"?: string,"estado"?: string,"id"?: string,"nombre"?: string,"responsable_id"?: string | null,"rol"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "solicitud_acceso_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "cliente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "solicitud_acceso_responsable_id_fkey"
      columns: ["responsable_id"]
isOneToOne: false
      referencedRelation: "persona"
      referencedColumns: ["id"]
    }
                  ]
                },"tarifa_mes": {
                  Row: {
                    "creado_en": string,"mes": string,"tarifa_por_mil": number,"trials_cuentan_pago": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "creado_en"?: string,"mes": string,"tarifa_por_mil": number,"trials_cuentan_pago": boolean
                  }
                  Update: {
                    "creado_en"?: string,"mes"?: string,"tarifa_por_mil"?: number,"trials_cuentan_pago"?: boolean
                  }
                  Relationships: [
                    
                  ]
                },"version_esquema": {
                  Row: {
                    "aplicada_en": string,"huella": string,"nombre": string,"tipo": string
                  }
                  ComputedFields: never
                  Insert: {
                    "aplicada_en"?: string,"huella": string,"nombre": string,"tipo": string
                  }
                  Update: {
                    "aplicada_en"?: string,"huella"?: string,"nombre"?: string,"tipo"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "anular_invitacion":
{ Args: { "solicitud": string }; Returns: undefined
                           },
"aprobar_envio":
{ Args: { "envio": string,"huellas"?: Json }; Returns: {
              "actualizado_en": string,
"cliente_id": string,
"creado_en": string,
"datos": NonNullable<Json>,
"ejecuta": string,
"eliminado_en": string | null,
"estado": string,
"id": string,
"pedido_por": string,
"resultado": Json | null,
"tipo": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "encargo"
        isOneToOne: false
        isSetofReturn: true
      } },
"aprobar_solicitud":
{ Args: { "cliente": string,"rol": string,"solicitud": string }; Returns: undefined
                           },
"calcular_pagos":
{ Args: { "mes": string }; Returns: undefined
                           },
"cerrar_mes":
{ Args: { "mes": string }; Returns: undefined
                           },
"cerrar_mes_anterior":
{ Args: { "hoy"?: string }; Returns: string
                           },
"cliente_de_enlace":
{ Args: { "codigo": string }; Returns: string
                           },
"comprobar_rol_dado":
{ Args: { "cliente": string,"rol": string }; Returns: undefined
                           },
"crea_lecciones":
{ Args: { "cliente": string }; Returns: boolean
                           },
"crear_clave_mcp":
{ Args: { "dias"?: number,"nombre": string,"permisos": (string)[],"persona": string }; Returns: string
                           },
"crear_cliente":
{ Args: { "nombre": string }; Returns: string
                           },
"dar_check":
{ Args: { "cliente": string,"persona": string }; Returns: undefined
                           },
"dar_membresia":
{ Args: { "cliente": string,"persona": string,"responsable": string,"rol": string }; Returns: undefined
                           },
"email_confirmado":
{ Args: { "persona": string }; Returns: boolean
                           },
"en_prueba_en":
{ Args: { "cliente": string }; Returns: boolean
                           },
"enlace_pedir_acceso":
{ Args: { "cliente": string }; Returns: string
                           },
"enlaces_version_validos":
{ Args: { "enlaces": Json,"versiones": (string)[] }; Returns: boolean
                           },
"envio_para_revisar":
{ Args: { "envio": string }; Returns: {
              "cliente_id": string,
"clipper_id": string,
"comentario": string | null,
"creado_en": string,
"cuenta_social_id": string,
"eliminado_en": string | null,
"enlace_drive": string,
"enlaces_version": NonNullable<Json>,
"estado": string,
"huellas_version": NonNullable<Json>,
"id": string,
"revisado_en": string | null,
"revisado_por": string | null,
"tipo": string,
"version_ids": (string)[]
            }
                          SetofOptions: {
        from: "*"
        to: "envio_revision"
        isOneToOne: true
        isSetofReturn: false
      } },
"es_superadmin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"estado_pedir_acceso":
{ Args: { "codigo": string,"email": string }; Returns: string
                           },
"fijar_destino_metricas":
{ Args: { "clave": string,"url": string }; Returns: undefined
                           },
"fijar_meta_persona":
{ Args: { "clips": number,"persona": string,"trials": number }; Returns: undefined
                           },
"ganado_en":
{ Args: { "cliente": string,"desde": string,"hasta": string }; Returns: {
              "cliente_id": string,"comentarios": number,"compartidos": number,"cuenta_social_id": string,"likes": number,"persona_id": string,"publicacion_id": string,"publicada_en": string,"tipo": string,"vistas": number
            }[]
                           },
"ganadores":
{ Args: { "ahora"?: string,"cliente": string }; Returns: Json
                           },
"ganadores_p80":
{ Args: { "ahora"?: string,"cliente": string }; Returns: {
              "medidas": number,"p80": number,"red": string
            }[]
                           },
"ganchos_medidos":
{ Args: { "ahora"?: string,"cliente": string }; Returns: Json
                           },
"gastar_encargo_publicar":
{ Args: { "cliente": string,"cuenta": string,"pub": string,"tipo": string,"version": string }; Returns: undefined
                           },
"gestiona_algun_cliente":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"gestiona_solicitud":
{ Args: { "cliente": string }; Returns: boolean
                           },
"guardar_clave_zernio":
{ Args: { "clave": string }; Returns: undefined
                           },
"huellas_version_validas":
{ Args: { "huellas": Json,"versiones": (string)[] }; Returns: boolean
                           },
"invitar":
{ Args: { "cliente": string,"email": string,"rol": string }; Returns: undefined
                           },
"kpis":
{ Args: { "cliente": string,"desde": string,"hasta": string }; Returns: {
              "comentarios": number,"compartidos": number,"cuentas_activas": number,"editados": number,"likes": number,"pegando": number,"subidos": number,"vistas": number
            }[]
                           },
"lanzar_metricas_hora":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"leer_clave_zernio":
{ Args: { "persona": string }; Returns: string
                           },
"llama_servicio":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"marcar_pagado":
{ Args: { "pago": string }; Returns: undefined
                           },
"membresias_invitadas":
{ Args: { "email": string,"persona": string }; Returns: undefined
                           },
"metas_hoy":
{ Args: { "persona": string,"zona"?: string }; Returns: {
              "clips": number,"meta_clips": number,"meta_trials": number,"trials": number
            }[]
                           },
"metricas_por":
{ Args: { "cliente": string,"desde": string,"hasta": string,"por": string }; Returns: {
              "clave": string,"comentarios": number,"compartidos": number,"likes": number,"nombre": string,"publicada_en": string,"publicados": number,"red": string,"tipo": string,"vistas": number
            }[]
                           },
"nuevo_ulid":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"pasar_al_feed":
{ Args: { "publicacion": string }; Returns: string
                           },
"pedir_acceso":
{ Args: { "codigo": string,"email": string,"nombre": string }; Returns: undefined
                           },
"pedir_cambios":
{ Args: { "comentario": string,"envio": string }; Returns: undefined
                           },
"primer_dia":
{ Args: { "mes": string }; Returns: string
                           },
"publicaciones_de_cuenta":
{ Args: { "cuenta": string,"desde": string }; Returns: {
              "huella_dhash": string,"id": string,"publicada_en": string,"tipo": string
            }[]
                           },
"publicaciones_de_cuenta_con_feed":
{ Args: { "cuenta": string,"desde": string }; Returns: {
              "al_feed_en": string,"huella_dhash": string,"id": string,"publicada_en": string,"tipo": string
            }[]
                           },
"publicaciones_hoy_cuentas":
{ Args: { "cliente": string,"zona"?: string }; Returns: {
              "cuenta_social_id": string,"id": string,"publicada_en": string,"tipo": string
            }[]
                           },
"publicar_aprobado":
{ Args: { "cliente": string,"cuenta": string,"pub": string,"tipo": string,"version": string }; Returns: boolean
                           },
"puede_dar_rol":
{ Args: { "cliente": string,"rol": string }; Returns: boolean
                           },
"puede_fijar_meta":
{ Args: { "persona": string }; Returns: boolean
                           },
"puede_publicar_estilo":
{ Args: { "cliente": string }; Returns: boolean
                           },
"puede_revisar":
{ Args: { "cliente": string }; Returns: boolean
                           },
"quitar_check":
{ Args: { "cliente": string,"persona": string }; Returns: undefined
                           },
"quitar_de_cliente":
{ Args: { "cliente": string,"persona": string }; Returns: undefined
                           },
"rechazar_solicitud":
{ Args: { "solicitud": string }; Returns: undefined
                           },
"responsable_para":
{ Args: { "cliente": string,"rol": string }; Returns: string
                           },
"resumen_clippers":
{ Args: { "cliente": string,"desde": string,"hasta": string }; Returns: {
              "clips": number,"cuentas": number,"en_prueba": boolean,"nombre": string,"persona_id": string,"trials": number,"vistas": number
            }[]
                           },
"revocar_clave_mcp":
{ Args: { "id": string }; Returns: undefined
                           },
"rol_de_persona":
{ Args: { "cliente": string,"persona": string }; Returns: string
                           },
"rol_en":
{ Args: { "cliente": string }; Returns: string
                           },
"tarifa_del_mes":
{ Args: { "mes": string }; Returns: {
              "tarifa_por_mil": number,"trials_cuentan_pago": boolean
            }[]
                           },
"tomar_encargos":
{ Args: Record<PropertyKey, never>; Returns: {
              "actualizado_en": string,
"cliente_id": string,
"creado_en": string,
"datos": NonNullable<Json>,
"ejecuta": string,
"eliminado_en": string | null,
"estado": string,
"id": string,
"pedido_por": string,
"resultado": Json | null,
"tipo": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "encargo"
        isOneToOne: false
        isSetofReturn: true
      } },
"ultimo_acceso":
{ Args: { "personas": (string)[] }; Returns: {
              "persona_id": string,"ultimo_acceso": string
            }[]
                           },
"usar_clave_mcp":
{ Args: { "clave": string }; Returns: Json
                           },
"ve_de_persona":
{ Args: { "cliente": string,"persona": string }; Returns: boolean
                           },
"ve_estilos_de":
{ Args: { "cliente": string }; Returns: boolean
                           },
"ve_formacion":
{ Args: { "cliente": string }; Returns: boolean
                           },
"ve_todo_el_cliente":
{ Args: { "cliente": string }; Returns: boolean
                           },
"version_esquema_actual":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"vistas_por_dia":
{ Args: { "cliente": string,"cortes": (string)[],"solo_trial"?: boolean }; Returns: {
              "desde": string,"hasta": string,"n": number,"vistas": number
            }[]
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
