import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const reply = (status: number, body: object) => Response.json(body,{status,headers:cors});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null,{headers:cors});
  if (request.method !== 'POST') return reply(405,{message:'Method not allowed.'});
  const authorization = request.headers.get('authorization') ?? '';
  if (!authorization.startsWith('Bearer ')) return reply(401,{message:'Sign in again to invite an operator.'});

  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const redirectTo = Deno.env.get('STAYDESK_INVITE_REDIRECT_URL');
    const server = createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
    const {data:identity,error:authError} = await server.auth.getUser(authorization.slice(7));
    if (authError || !identity.user) return reply(401,{message:'Sign in again to invite an operator.'});
    const operator = createClient(url,key,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
    const session = await operator.rpc('staydesk_session_expiry');
    if (session.error || !session.data) return reply(401,{message:'Sign in again to invite an operator.'});

    const {data:admin,error:adminError} = await server.from('staydesk_admins').select('user_id').eq('user_id',identity.user.id).maybeSingle();
    if (adminError) throw adminError;
    if (!admin) return reply(403,{message:'Only platform administrators can invite operators.'});

    const payload = await request.json().catch(() => null);
    const email = typeof payload?.email === 'string' ? payload.email.trim().toLowerCase() : '';
    const workspaceId = typeof payload?.workspaceId === 'string' ? payload.workspaceId : '';
    if (!uuid.test(workspaceId) || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return reply(400,{message:'Enter a valid email address and select an active workspace.'});
    }

    const membership = async (apply: boolean) => {
      const {data,error} = await server.rpc('staydesk_invite_membership',{
        target_workspace:workspaceId,target_email:email,apply_membership:apply
      });
      if (error) throw error;
      return data;
    };
    const messages: Record<string,string> = {
      unavailable:'This workspace is suspended or no longer exists.',
      administrator:'This email belongs to a platform administrator.',
      other_workspace:'This account is assigned to a different workspace.'
    };
    const current = await membership(false);
    if (messages[current]) return reply(409,{message:messages[current]});
    if (current === 'already_assigned') return reply(200,{message:'This account already has access to this workspace.'});

    let invited = false;
    if (current === 'missing') {
      if (!redirectTo) return reply(503,{message:'The invitation redirect URL has not been configured.'});
      const {error} = await server.auth.admin.inviteUserByEmail(email,{redirectTo});
      if (error) {
        if (await membership(false) === 'missing') return reply(502,{message:'The invitation email could not be sent. Check the email configuration and try again.'});
      } else invited = true;
    }

    const result = await membership(true);
    if (messages[result]) return reply(409,{message:messages[result]});
    if (result !== 'assigned' && result !== 'already_assigned') {
      return reply(409,{message:'Workspace access could not be assigned. Retry the invitation.'});
    }
    return reply(200,{message:invited ? 'Invitation sent and workspace access assigned.' : 'Workspace access assigned. This operator can sign in with their existing account.'});
  } catch (error) {
    console.error('Workspace invitation failed',error instanceof Error ? error.name : 'Database error');
    return reply(500,{message:'The invitation could not be completed. Please try again.'});
  }
});
