"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import axios from "axios";
import { AlertCircle, Bot, Loader2, Shuffle } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { agentAvatarUrl, randomAvatarSeed } from "@/lib/avatar";

/** Keeps the first render identical on server and client; replaced on mount. */
const DEFAULT_SEED = "orbit";

const MAX_NAME = 80;
const MAX_DESCRIPTION = 500;

const CreateAgentPage = () => {
  const router = useRouter();

  const [seed, setSeed] = React.useState(DEFAULT_SEED);
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [nameError, setNameError] = React.useState<string | null>(null);

  // Give every visit a fresh avatar without breaking hydration.
  React.useEffect(() => {
    setSeed(randomAvatarSeed());
  }, []);

  const shuffleImage = () => {
    setSeed(randomAvatarSeed());
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    const trimmedName = name.trim();
    const trimmedDescription = description.trim();

    setFormError(null);
    setNameError(null);

    if (!trimmedName) {
      setNameError("Agent name is required.");
      return;
    }

    if (trimmedName.length > MAX_NAME) {
      setNameError(`Agent name must be ${MAX_NAME} characters or fewer.`);
      return;
    }

    setIsSubmitting(true);

    try {
      const { data } = await axios.post<{ agent?: { id?: string } }>(
        "/api/agent",
        {
          name: trimmedName,
          description: trimmedDescription,
          agentImage: agentAvatarUrl(seed),
        }
      );

      // Stay disabled through the navigation so a second submit cannot
      // create a duplicate agent.
      const newAgentId = data?.agent?.id;
      router.push(
        newAgentId ? `/workspace/agent/${newAgentId}` : "/workspace"
      );
      router.refresh();
      return;
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        const data = error.response?.data as
          | { message?: string; field?: string }
          | undefined;

        if (status === 401) {
          setFormError("Your session expired. Please sign in again.");
        } else if (status === 400 && data?.field === "name") {
          setNameError(data.message ?? "Please check the agent name.");
        } else if (data?.message) {
          setFormError(data.message);
        } else if (error.code === "ERR_NETWORK") {
          setFormError("Network error - check your connection and try again.");
        } else {
          setFormError("Something went wrong. Please try again.");
        }
      } else {
        setFormError("Something went wrong. Please try again.");
      }

      console.error("Failed to create agent:", error);
      setIsSubmitting(false);
    }
  };

  const isNameTooLong = name.trim().length > MAX_NAME;
  const isDescriptionTooLong = description.trim().length > MAX_DESCRIPTION;
  const canSubmit =
    Boolean(name.trim()) &&
    !isNameTooLong &&
    !isDescriptionTooLong &&
    !isSubmitting;

  return (
    <div className="mx-auto w-full max-w-xl px-6 py-10">
      <header className="mb-6 space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">
          Create New Agent
        </h1>
        <p className="text-sm text-muted-foreground">
          Set up your AI agent by choosing an avatar, name, and description. You
          can configure its tools and behavior later.
        </p>
      </header>

      <form onSubmit={handleSubmit} noValidate>
        <fieldset disabled={isSubmitting} className="contents">
          <Card>
            <CardContent className="space-y-6">
              {formError ? (
                <Alert variant="destructive">
                  <AlertCircle />
                  <AlertTitle>Could not create agent</AlertTitle>
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              ) : null}

              {/* Avatar + shuffle */}
              <div className="flex flex-col items-center gap-3 py-2">
                <Avatar className="size-24 bg-muted">
                  <AvatarImage src={agentAvatarUrl(seed)} alt="Agent avatar" />
                  <AvatarFallback>
                    <Bot className="size-9 text-muted-foreground" />
                  </AvatarFallback>
                </Avatar>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={shuffleImage}
                >
                  <Shuffle />
                  Shuffle Image
                </Button>
              </div>

              {/* Agent name */}
              <div className="space-y-2">
                <Label htmlFor="agent-name">Agent Name</Label>
                <Input
                  id="agent-name"
                  name="name"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    if (nameError) setNameError(null);
                  }}
                  placeholder="e.g. Research Assistant"
                  autoComplete="off"
                  maxLength={MAX_NAME}
                  aria-invalid={Boolean(nameError)}
                  aria-describedby={nameError ? "agent-name-error" : undefined}
                  className="h-9"
                />
                {nameError ? (
                  <p id="agent-name-error" className="text-sm text-destructive">
                    {nameError}
                  </p>
                ) : null}
              </div>

              {/* Agent description */}
              <div className="space-y-2">
                <Label htmlFor="agent-description">
                  Agent Description
                  <span className="font-normal text-muted-foreground">
                    (optional)
                  </span>
                </Label>
                <Textarea
                  id="agent-description"
                  name="description"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Describe what this agent will help you with..."
                  rows={4}
                  maxLength={MAX_DESCRIPTION}
                />
                <p className="text-right text-xs text-muted-foreground">
                  {description.trim().length}/{MAX_DESCRIPTION}
                </p>
              </div>
            </CardContent>

            <CardFooter className="justify-end gap-2">
              <Button
                variant="outline"
                render={<Link href="/workspace" />}
                nativeButton={false}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={!canSubmit}>
                {isSubmitting ? <Loader2 className="animate-spin" /> : null}
                {isSubmitting ? "Creating..." : "Create Agent"}
              </Button>
            </CardFooter>
          </Card>
        </fieldset>
      </form>
    </div>
  );
};

export default CreateAgentPage;
